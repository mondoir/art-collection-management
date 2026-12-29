import { Router, type IRouter } from "express";
import { overdueLoan } from "../../lib/collection-metrics";
import { pageWindow, pageHeaders } from "../../lib/page-window";
import { hiddenLoan, documentPath, requireLink } from "../../lib/document-policy";
import { organisationCurrency } from "../../lib/organisation-currency";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db, artworksTable, loansTable, loanObjectsTable } from "@workspace/db";
import { optionalText, resolveParty } from "../../lib/counterparty";
import { unassignedLocations } from "../../lib/borrower-location";
import { receiptReview } from "../../lib/receipt-review";
import { CreateLoanBody, ListLoansQueryParams } from "@workspace/api-zod";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { requireCurrencyScale, parseCurrencyCodeOrNull, parseOptionalDecimalMoney } from "../../lib/money";
import { isSafeHttpOrMediaUrl, isValidEmailAddress } from "../../lib/validators";
import { isCalendarDate, today } from "../../lib/calendar-date";
import { parseArtworkIdList, findConflictingLoan, getArtworkLookupMap } from "./shared";

const router: IRouter = Router();

// --- Loans In & Loans Out ---
router.get("/loans", async (req, res, next) => {
  try {
    const {limit,offset}=pageWindow(req,200,500);
    const parsed=ListLoansQueryParams.safeParse({...req.query,limit,offset});
    const {loanType,status:statusFilter,search}=parsed.success?parsed.data:{};
    const canViewValuations = Boolean(req.operator?.permissions.canViewValuations);

    const conditions = [];
    if (loanType && loanType !== "all") conditions.push(eq(loansTable.loanType, loanType));
    if (req.query["view"] === "overdue") conditions.push(overdueLoan(today()));
    if (statusFilter && statusFilter !== "all") conditions.push(eq(loansTable.status, statusFilter));

    if(search?.trim()){
      const term=`%${search.trim()}%`;
      conditions.push(or(ilike(loansTable.loanNumber,term),ilike(loansTable.institutionName,term),ilike(loansTable.exhibitionTitle,term),ilike(loansTable.status,term),sql`EXISTS(SELECT FROM artworks a WHERE a.id=ANY(ARRAY[${loansTable.artworkId}] || ARRAY(SELECT lo.artwork_id FROM loan_objects lo WHERE lo.loan_id=${loansTable.id})) AND (a.title ILIKE ${term} OR a.accession_number ILIKE ${term} OR a.object_number ILIKE ${term}))`));
    }
    const rows = await db
      .select()
      .from(loansTable)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(loansTable.startDate), desc(loansTable.id))
      .limit(limit)
      .offset(offset);

    pageHeaders(res,await db.$count(loansTable,and(...conditions)),offset,rows.length);
    const artMap = await getArtworkLookupMap(rows.map((r) => r.artworkId));
    const unassigned = await unassignedLocations(db, rows);
    const review = await receiptReview(db, { loans: rows.map((r) => r.id) });

    res.setHeader("Cache-Control","private, no-store");
    res.json(
      rows.map((r) => {
        const art = artMap.get(r.artworkId);
        return {
          ...r,...(!canViewValuations?hiddenLoan:{}),
          contactName: canViewValuations ? r.contactName : null,
          contactEmail: canViewValuations ? r.contactEmail : null,
          insuranceValueAed: canViewValuations ? r.insuranceValueAed : null,
          artworkTitle: art?.title ?? null,
          accessionNumber: art?.accessionNumber ?? null,
          receiptsToReview: [...new Set(review.filter((row) => row.loan === r.id).map((row) => row.reference))],
          unassignedLocation: unassigned.get(r.id)?.join(", ") ?? null,
          createdAt: r.createdAt.toISOString(),
        };
      }),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/loans", requirePermission("canManageLoans"), async (req, res, next) => {
  try {
    const parsed = CreateLoanBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid loan agreement fields." });
      return;
    }

    const data = parsed.data;
    if (!isCalendarDate(data.startDate) || !isCalendarDate(data.endDate)) {
      res.status(400).json({
        error: "Loan startDate and endDate must be valid calendar dates (YYYY-MM-DD).",
        code: "INVALID_DATE",
      });
      return;
    }
    if (data.endDate < data.startDate) {
      res.status(400).json({
        error: "Loan endDate must be on or after startDate.",
        code: "INVALID_DATE_RANGE",
      });
      return;
    }

    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const allArtworkIds = parseArtworkIdList(data.artworkId, rawBody["artworkIds"]).sort((a, b) => a - b);

    // F03 + H3 + P0-A: Strictly whitelist 'requested' on creation (no approved/active/returned/cancelled/arbitrary status)
    const requestedStatus = data.status ?? "requested";
    if (requestedStatus === "approved") {
      res.status(403).json({
        error: "A loan request must be approved separately by a different Registrar or Super Admin.",
        code: "SELF_APPROVAL_FORBIDDEN",
      });
      return;
    }
    if (requestedStatus !== "requested") {
      res.status(400).json({
        error:
          "New loans must be created in 'requested' status, approved by a second staff member, and then activated via PATCH with a signed agreement.",
        code: "LOAN_LIFECYCLE_REQUIRED",
      });
      return;
    }

    const agreementSignedAt =
      typeof rawBody["agreementSignedAt"] === "string" ? rawBody["agreementSignedAt"].trim() || null : null;
    if (agreementSignedAt && !isCalendarDate(agreementSignedAt)) {
      res.status(400).json({ error: "agreementSignedAt must be a valid YYYY-MM-DD date.", code: "INVALID_DATE" });
      return;
    }
    let normalizedInsuranceValue: string | null = null;
    try {
      normalizedInsuranceValue = parseOptionalDecimalMoney(data.insuranceValueAed);
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : "Insurance value must be a non-negative decimal amount.",
        code: "VALIDATION_ERROR",
      });
      return;
    }
    let requestedLoanCurrency: string | null = null;
    if (data.currency !== undefined && data.currency !== null && data.currency !== "") {
      requestedLoanCurrency = parseCurrencyCodeOrNull(data.currency);
      if (!requestedLoanCurrency) {
        res.status(400).json({ error: "Loan currency must be a valid ISO 4217 currency code.", code: "VALIDATION_ERROR" });
        return;
      }
    }
    if (typeof data.contactEmail === "string" && !isValidEmailAddress(data.contactEmail)) {
      res.status(400).json({ error: "Contact email must be a valid email address.", code: "INVALID_EMAIL" });
      return;
    }
    for (const urlField of ["agreementDocumentUrl", "insuranceCertificateUrl", "facilityReportUrl"] as const) {
      const val = rawBody[urlField];
      await requireLink(req,val,urlField==="insuranceCertificateUrl"?"insurance":"loan_agreement",data.artworkId);
      if (typeof val === "string" && !documentPath.test(val)&&!isSafeHttpOrMediaUrl(val)) {
        res.status(400).json({
          error: `${urlField} must use http://, https://, or an internal /api/media/ path.`,
          code: "INVALID_URL",
        });
        return;
      }
    }

    // R03 + P0-A + P0-B: Acquire deterministic per-object FOR UPDATE locks, validate custody eligibility and overlap,
    // then insert loan + loan_objects + audit log inside ONE atomic transaction so concurrent bookings cannot race.
    const created = await db.transaction(async (tx) => {
      const lockedArts = await tx
        .select({
          id: artworksTable.id,
          status: artworksTable.status,
          legalStatus: artworksTable.legalStatus,
          numberType: artworksTable.numberType,
          deletedAt: artworksTable.deletedAt,
        })
        .from(artworksTable)
        .where(inArray(artworksTable.id, allArtworkIds))
        .orderBy(artworksTable.id)
        .for("update");

      if (lockedArts.length !== allArtworkIds.length) {
        throw Object.assign(new Error("One or more linked artworks do not exist."), {
          statusCode: 400,
          code: "INVALID_ARTWORK",
        });
      }
      for (const a of lockedArts) {
        if (a.deletedAt) {
          throw Object.assign(new Error(`Archived artwork #${a.id} cannot be placed on loan.`), {
            statusCode: 409,
            code: "CUSTODY_LOCKED",
          });
        }
        if (a.status === "deaccessioned") {
          throw Object.assign(new Error(`Deaccessioned artwork #${a.id} cannot be placed on loan.`), {
            statusCode: 409,
            code: "CUSTODY_LOCKED",
          });
        }
        if (data.loanType === "loan_in" && (a.legalStatus === "permanent_collection" || a.numberType === "accession")) {
          throw Object.assign(
            new Error(`Artwork #${a.id} is already in the permanent collection and cannot be placed on an inward loan (Loan In).`),
            { statusCode: 400, code: "OWNED_OBJECT_LOAN_IN" },
          );
        }
        if (data.loanType === "loan_out" && ["returned_to_lender","returned_to_owner"].includes(a.status)) {
          throw Object.assign(
            new Error(`Artwork #${a.id} has been returned to its lender and cannot be dispatched on a Loan Out.`),
            { statusCode: 409, code: "CUSTODY_LOCKED" },
          );
        }
      }

      const conflict = await findConflictingLoan(allArtworkIds, data.startDate, data.endDate, undefined, tx);
      if (conflict) {
        throw Object.assign(
          new Error(`Artwork is already booked under loan ${conflict.loanNumber} (${conflict.startDate} to ${conflict.endDate}).`),
          { statusCode: 409, code: "LOAN_OVERLAP" },
        );
      }

      const effectiveLoanCurrency = await organisationCurrency(tx,requestedLoanCurrency);
      requireCurrencyScale(normalizedInsuranceValue, effectiveLoanCurrency);

      // Which party, not merely which name. A namesake on file has to be chosen or told apart.
      const party = await resolveParty(tx, { id: rawBody["counterpartyId"], name: data.institutionName, locality: rawBody["counterpartyLocality"], reference: rawBody["counterpartyReference"], separate: rawBody["separateCounterparty"] });

      const [row] = await tx
        .insert(loansTable)
        .values({
          loanNumber: data.loanNumber.trim().toUpperCase(),
          loanType: data.loanType,
          artworkId: data.artworkId,
          institutionName: data.institutionName.trim(),
          counterpartyId: party.id,
          counterpartySite: optionalText(rawBody["counterpartySite"]),
          contactName: data.contactName ?? null,
          contactEmail: data.contactEmail ?? null,
          exhibitionTitle: data.exhibitionTitle ?? null,
          purpose: typeof rawBody["purpose"] === "string" ? rawBody["purpose"].trim() || null : null,
          startDate: data.startDate,
          endDate: data.endDate,
          status: "requested",
          requestedBy: req.operator?.user.fullName ?? "Registrar",
          requestedByUserId: req.operator?.user.id ?? null,
          approvedBy: null,
          approvedAt: null,
          agreementSignedByStaff:
            typeof rawBody["agreementSignedByStaff"] === "string" ? rawBody["agreementSignedByStaff"].trim() || null : null,
          agreementSignedByCounterparty:
            typeof rawBody["agreementSignedByCounterparty"] === "string"
              ? rawBody["agreementSignedByCounterparty"].trim() || null
              : null,
          agreementSignedAt,
          agreementDocumentUrl:
            typeof rawBody["agreementDocumentUrl"] === "string" ? rawBody["agreementDocumentUrl"].trim() || null : null,
          insuranceCertificateUrl:
            typeof rawBody["insuranceCertificateUrl"] === "string" ? rawBody["insuranceCertificateUrl"].trim() || null : null,
          facilityReportUrl:
            typeof rawBody["facilityReportUrl"] === "string" ? rawBody["facilityReportUrl"].trim() || null : null,
          artworkIdsJson: allArtworkIds.length > 1 ? JSON.stringify(allArtworkIds) : null,
          insuranceValueAed: normalizedInsuranceValue,
          currency: effectiveLoanCurrency,
          courierRequired: data.courierRequired ?? true,
          specialConditions: data.specialConditions ?? null,
          notes: data.notes ?? null,
        })
        .returning();

      if (allArtworkIds.length > 0) {
        await tx
          .insert(loanObjectsTable)
          .values(allArtworkIds.map((artId) => ({ loanId: row!.id, artworkId: artId })))
          .onConflictDoNothing();
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: data.loanType === "loan_in" ? "Loans In" : "Loans Out",
        action: "CREATE_LOAN",
        entityType: "loan",
        entityId: row!.id,
        summary: `Created ${row!.loanNumber} (${data.loanType}) with ${row!.institutionName} for ${allArtworkIds.length} object(s).`,
      });

      return row!;
    });

    const artMap = await getArtworkLookupMap([data.artworkId]);
    const art = artMap.get(data.artworkId);

    res.status(201).json({
      ...created,
      artworkTitle: art?.title ?? null,
      accessionNumber: art?.accessionNumber ?? null,
      createdAt: created.createdAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
