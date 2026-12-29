import { Router, type IRouter } from "express";
import { releaseForeignReceipts } from "../../lib/arrivals";
import { requireKnownLoanFields } from "../../lib/loan-fields";
import { documentPath, requireLink } from "../../lib/document-policy";
import { and, eq, inArray } from "drizzle-orm";
import { db, artworksTable, entryExitsTable, loansTable, loanObjectsTable } from "@workspace/db";
import { UpdateLoanBody, UpdateLoanParams } from "@workspace/api-zod";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { normalizeDecimalMoney, requireCurrencyScale, requireRestatedAmount, parseCurrencyCodeOrNull, parseOptionalDecimalMoney } from "../../lib/money";
import { isSafeHttpOrMediaUrl, isValidEmailAddress } from "../../lib/validators";
import { isCalendarDate, today } from "../../lib/calendar-date";
import { parseArtworkIdList, findConflictingLoan, getArtworkLookupMap } from "./shared";

import { requireDispatchable } from "./loan-dispatchable";
import type { LoanMovement } from "./loan-movement";
import { dispatchLoanOut, returnLoanOut } from "./loan-movement-out";
import { receiveLoanIn, returnLoanIn } from "./loan-movement-in";

const router: IRouter = Router();

/** Editing any of these from an old copy would undo another person's change. */
const LOAN_TERMS = ["startDate", "endDate", "institutionName", "insuranceValueAed", "currency", "artworkIds", "contactName", "contactEmail", "exhibitionTitle", "specialConditions", "notes", "agreementDocumentUrl"];

router.patch("/loans/:id", requirePermission("canManageLoans"), async (req, res, next) => {
  try {
    const params = UpdateLoanParams.safeParse(req.params);
    const body = UpdateLoanBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid loan update payload." });
      return;
    }

    const raw = (req.body ?? {}) as Record<string, unknown>;
    let normalizedPatchInsurance: string | null | undefined = undefined;
    if (body.data.insuranceValueAed !== undefined) {
      try {
        normalizedPatchInsurance = parseOptionalDecimalMoney(body.data.insuranceValueAed);
      } catch (e) {
        res.status(400).json({
          error: e instanceof Error ? e.message : "Insurance value must be a non-negative decimal amount.",
          code: "VALIDATION_ERROR",
        });
        return;
      }
    }
    let normalizedPatchCurrency: string | undefined = undefined;
    if (body.data.currency !== undefined && body.data.currency !== null && body.data.currency !== "") {
      const parsedCurr = parseCurrencyCodeOrNull(body.data.currency);
      if (!parsedCurr) {
        res.status(400).json({
          error: "Loan currency must be a valid ISO 4217 currency code.",
          code: "VALIDATION_ERROR",
        });
        return;
      }
      normalizedPatchCurrency = parsedCurr;
    }
    if (typeof raw["contactEmail"] === "string" && !isValidEmailAddress(raw["contactEmail"])) {
      res.status(400).json({ error: "Contact email must be a valid email address.", code: "INVALID_EMAIL" });
      return;
    }
    for (const urlField of ["agreementDocumentUrl", "insuranceCertificateUrl", "facilityReportUrl"] as const) {
      const val = raw[urlField];
      if (typeof val === "string" && !documentPath.test(val)&&!isSafeHttpOrMediaUrl(val)) {
        res.status(400).json({
          error: `${urlField} must use http://, https://, or an internal /api/media/ path.`,
          code: "INVALID_URL",
        });
        return;
      }
    }
    const hasNewArtworkIds = Array.isArray(raw["artworkIds"]);
    const todayDate = today();
    const actorName = req.operator?.user.fullName ?? "Registrar";
    const actorId = req.operator?.user.id ?? null;
    const actorRole = req.operator?.user.role;

    const LOAN_TRANSITIONS: Record<string, Set<string>> = {
      requested: new Set(["approved", "cancelled"]),
      approved: new Set(["active", "cancelled", "requested"]),
      active: new Set(["returned"]),
      returned: new Set(),
      cancelled: new Set(),
    };

    // P0-A + R03 + R04: Lock the loan row AND all linked artwork rows inside ONE transaction before validating
    // transitions, overlaps, approval rules, or executing dispatch/return custody updates.
    const updated = await db.transaction(async (tx) => {
      const [existingLoan] = await tx
        .select()
        .from(loansTable)
        .where(eq(loansTable.id, params.data.id))
        .for("update")
        .limit(1);

      if (!existingLoan) {
        throw Object.assign(new Error("Loan agreement not found."), { statusCode: 404, code: "NOT_FOUND" });
      }

      requireKnownLoanFields(raw, existingLoan);
      // An edit made from an older copy would undo someone else's change.
      const expected = raw["expectedUpdatedAt"];
      // A status change is guarded by the state machine. A plain edit has to name what it edits.
      if (expected === undefined && (raw["status"] ?? existingLoan.status) === existingLoan.status && LOAN_TERMS.some((key) => raw[key] !== undefined)) {
        throw Object.assign(new Error("Send the version of the loan you are editing."), { statusCode: 428, code: "REVISION_REQUIRED" });
      }
      if (expected !== undefined && expected !== existingLoan.updatedAt.toISOString()) {
        throw Object.assign(new Error("This loan was changed by someone else. Close it, review the current record and edit again."), { statusCode: 409, code: "STALE_RECORD" });
      }

      for(const field of ['agreementDocumentUrl','insuranceCertificateUrl','facilityReportUrl'] as const)await requireLink(req,raw[field],field==='insuranceCertificateUrl'?'insurance':'loan_agreement',existingLoan.artworkId);
      const nextStartDate = body.data.startDate ?? existingLoan.startDate;
      const nextEndDate = body.data.endDate ?? existingLoan.endDate;
      const nextStatus = body.data.status ?? existingLoan.status;

      if (existingLoan.status === "returned" || existingLoan.status === "cancelled") {
        throw Object.assign(
          new Error(`Loan ${existingLoan.loanNumber} is terminal (${existingLoan.status}) and cannot be modified.`),
          { statusCode: 409, code: "TERMINAL_RECORD_IMMUTABLE" },
        );
      }
      if (nextStatus !== existingLoan.status) {
        const allowed = LOAN_TRANSITIONS[existingLoan.status] ?? new Set();
        if (!allowed.has(nextStatus)) {
          throw Object.assign(
            new Error(`Cannot transition loan from '${existingLoan.status}' to '${nextStatus}'.`),
            { statusCode: 400, code: "INVALID_STATUS_TRANSITION" },
          );
        }
      }

      if (!isCalendarDate(nextStartDate) || !isCalendarDate(nextEndDate)) {
        throw Object.assign(new Error("Loan startDate and endDate must be valid calendar dates (YYYY-MM-DD)."), {
          statusCode: 400,
          code: "INVALID_DATE",
        });
      }
      if (nextEndDate < nextStartDate) {
        throw Object.assign(new Error("Loan endDate must be on or after startDate."), {
          statusCode: 400,
          code: "INVALID_DATE_RANGE",
        });
      }

      // R04: Dispatched/active loans have immutable object membership so dispatched works cannot be silently dropped
      if (hasNewArtworkIds && existingLoan.status === "active") {
        throw Object.assign(new Error("Object membership on an active dispatched loan cannot be replaced."), {
          statusCode: 409,
          code: "LOAN_MEMBERSHIP_LOCKED",
        });
      }

      // P0-A & MCM-072-05: Material amendments to an approved loan (including insurance amount OR currency) require reverting to 'requested' for fresh 2nd-person approval
      const existingInsNorm = existingLoan.insuranceValueAed == null ? null : normalizeDecimalMoney(existingLoan.insuranceValueAed);
      const nextInsNorm = normalizedPatchInsurance === undefined ? existingInsNorm : normalizedPatchInsurance;
      const insuranceAmountChanged = normalizedPatchInsurance !== undefined && nextInsNorm !== existingInsNorm;
      const existingCurrNorm = (existingLoan.currency || "AED").toUpperCase();
      const currencyChanged = normalizedPatchCurrency !== undefined && normalizedPatchCurrency !== existingCurrNorm;
      if (insuranceAmountChanged || currencyChanged) requireCurrencyScale(nextInsNorm, normalizedPatchCurrency ?? existingCurrNorm);
      const materialTermChanged =
        (body.data.startDate !== undefined && body.data.startDate !== existingLoan.startDate) ||
        (body.data.endDate !== undefined && body.data.endDate !== existingLoan.endDate) ||
        (typeof raw["institutionName"] === "string" && raw["institutionName"].trim() !== existingLoan.institutionName) ||
        insuranceAmountChanged ||
        currencyChanged ||
        hasNewArtworkIds;
      if (existingLoan.status === "approved" && materialTermChanged && nextStatus !== "requested") {
        throw Object.assign(
          new Error("Material changes to dates, venue, insurance amount or currency, or objects on an approved loan require resetting status to 'requested' for re-approval."),
          { statusCode: 409, code: "REAPPROVAL_REQUIRED" },
        );
      }

      // MCM-073-05: Governed loan lifecycle matrix for active, overdue, and terminal loans.
      const amendmentReason = typeof raw["amendmentReason"] === "string" ? raw["amendmentReason"].trim() : "";
      if ((existingLoan.status === "returned" || existingLoan.status === "cancelled") && materialTermChanged) {
        throw Object.assign(
          new Error(`Cannot alter material terms on a ${existingLoan.status} loan; terminal loan records are immutable.`),
          { statusCode: 409, code: "LOAN_TERMINAL_IMMUTABLE" },
        );
      }
      const isActiveAmendment =
        (existingLoan.status === "active" || existingLoan.status === "overdue") && materialTermChanged;
      if (isActiveAmendment) {
        const opRole = req.operator?.user.role;
        if (opRole !== "super_admin" && opRole !== "registrar") {
          throw Object.assign(
            new Error("Only a Registrar or Super Admin may execute a governed amendment on an active loan."),
            { statusCode: 403, code: "FORBIDDEN" },
          );
        }
        if (amendmentReason.length < 10) {
          throw Object.assign(
            new Error(
              "Material changes to dates, venue, insurance amount, or currency on an active loan require a governed amendment with an explicit amendmentReason (at least 10 characters).",
            ),
            { statusCode: 409, code: "ACTIVE_LOAN_AMENDMENT_REQUIRED" },
          );
        }
      }

      // After the approval and amendment guards: an edit that is allowed must still restate the figure.
      if (currencyChanged) requireRestatedAmount(existingLoan.insuranceValueAed, normalizedPatchInsurance, raw["confirmSameAmounts"]);

      // Lock all involved artwork rows deterministically inside the same transaction
      const joinedRows = await tx
        .select({ artworkId: loanObjectsTable.artworkId })
        .from(loanObjectsTable)
        .where(eq(loanObjectsTable.loanId, existingLoan.id));
      const retainedIds = Array.from(new Set([existingLoan.artworkId,...joinedRows.map(row=>row.artworkId)]));
      const allLoanArtIds = (
        hasNewArtworkIds
          ? parseArtworkIdList(existingLoan.artworkId, raw["artworkIds"])
          : retainedIds
      ).sort((a, b) => a - b);

      if (allLoanArtIds.length > 0) {
        // Lock both sides of a membership edit in one order, including works being removed.
        const lockIds = Array.from(new Set([...retainedIds,...allLoanArtIds]));
        const aggregate = await tx
          .select({
            id: artworksTable.id,
            status: artworksTable.status,
            currentLocationId: artworksTable.currentLocationId,
            deletedAt: artworksTable.deletedAt,
          })
          .from(artworksTable)
          .where(inArray(artworksTable.id, lockIds))
          .orderBy(artworksTable.id)
          .for("update");
        const requested = new Set(allLoanArtIds);
        const lockedArts = aggregate.filter(row=>requested.has(row.id));
        if(lockedArts.length!==requested.size)throw Object.assign(new Error("Linked artwork not found."),{statusCode:404,code:"NOT_FOUND"});
        // MCM-074-02: Only validate fresh dispatch custody availability when TRANSITIONING into 'active',
        // not when executing a governed amendment on an already-active loan whose own objects are already on_loan_out.
        const isTransitioningToActive = existingLoan.status !== "active" && nextStatus === "active";
        if (isTransitioningToActive) await requireDispatchable(tx, existingLoan, lockedArts, allLoanArtIds);
      }

      if (nextStatus !== "returned" && nextStatus !== "cancelled") {
        const conflict = await findConflictingLoan(allLoanArtIds, nextStartDate, nextEndDate, existingLoan.id, tx);
        if (conflict) {
          throw Object.assign(
            new Error(`Dates overlap with active/scheduled loan ${conflict.loanNumber} (${conflict.startDate} to ${conflict.endDate}).`),
            { statusCode: 409, code: "LOAN_OVERLAP" },
          );
        }
      }

      let nextApprovedBy = nextStatus === "requested" ? null : existingLoan.approvedBy;
      let nextApprovedAt = nextStatus === "requested" ? null : existingLoan.approvedAt;

      // H3 + H5: Server-derived loan approval; requester cannot self-approve their own loan
      if (nextStatus === "approved" && !existingLoan.approvedBy) {
        if (actorRole !== "super_admin" && actorRole !== "registrar") {
          throw Object.assign(new Error("Only Super Admin or Registrar roles may approve a loan."), {
            statusCode: 403,
            code: "FORBIDDEN",
          });
        }
        const isSelf =
          existingLoan.requestedByUserId != null && actorId != null
            ? existingLoan.requestedByUserId === actorId
            : Boolean(
                existingLoan.requestedBy &&
                  existingLoan.requestedBy.trim().toLowerCase() === actorName.trim().toLowerCase(),
              );
        if (isSelf) {
          throw Object.assign(new Error("A loan request cannot be approved by the same person who requested it."), {
            statusCode: 403,
            code: "SELF_APPROVAL_FORBIDDEN",
          });
        }
        nextApprovedBy = actorName;
        nextApprovedAt = todayDate;
      }

      const nextAgreementSignedAt =
        typeof raw["agreementSignedAt"] === "string"
          ? raw["agreementSignedAt"].trim() || null
          : existingLoan.agreementSignedAt;
      if (nextAgreementSignedAt && !isCalendarDate(nextAgreementSignedAt)) {
        throw Object.assign(new Error("agreementSignedAt must be a valid YYYY-MM-DD calendar date."), {
          statusCode: 400,
          code: "INVALID_DATE",
        });
      }

      // G13 + F8: Activating a loan requires formal approval AND a signed agreement date on file
      if (nextStatus === "active" && existingLoan.status !== "active" && existingLoan.counterpartyId === null) {
        throw Object.assign(new Error("Say which party this loan is with before activating it."), { statusCode: 409, code: "COUNTERPARTY_REQUIRED" });
      }
      if (nextStatus === "active") {
        if (!nextApprovedBy) {
          throw Object.assign(new Error("Loan must be formally approved (status = 'approved') before activation."), {
            statusCode: 400,
            code: "LOAN_APPROVAL_REQUIRED",
          });
        }
        if (!nextAgreementSignedAt) {
          throw Object.assign(
            new Error("Cannot activate a loan without a signed agreement on file (agreementSignedAt required)."),
            { statusCode: 400, code: "AGREEMENT_SIGNATURE_REQUIRED" },
          );
        }
      }

      const {
        insuranceValueAed: _rawPatchInsurance,
        currency: _rawPatchCurrency,
        confirmSameAmounts: _confirmation,
        ...restLoanPatch
      } = body.data;

      const [row] = await tx
        .update(loansTable)
        .set({
          ...restLoanPatch,
          ...(normalizedPatchInsurance !== undefined ? { insuranceValueAed: normalizedPatchInsurance } : {}),
          ...(normalizedPatchCurrency !== undefined ? { currency: normalizedPatchCurrency } : {}),
          approvedBy: nextApprovedBy,
          approvedAt: nextApprovedAt,
          agreementSignedAt: nextAgreementSignedAt,
          agreementSignedByStaff:
            typeof raw["agreementSignedByStaff"] === "string"
              ? raw["agreementSignedByStaff"].trim() || null
              : existingLoan.agreementSignedByStaff,
          agreementSignedByCounterparty:
            typeof raw["agreementSignedByCounterparty"] === "string"
              ? raw["agreementSignedByCounterparty"].trim() || null
              : existingLoan.agreementSignedByCounterparty,
          agreementDocumentUrl:
            typeof raw["agreementDocumentUrl"] === "string"
              ? raw["agreementDocumentUrl"].trim() || null
              : existingLoan.agreementDocumentUrl,
          insuranceCertificateUrl:
            typeof raw["insuranceCertificateUrl"] === "string"
              ? raw["insuranceCertificateUrl"].trim() || null
              : existingLoan.insuranceCertificateUrl,
          facilityReportUrl:
            typeof raw["facilityReportUrl"] === "string"
              ? raw["facilityReportUrl"].trim() || null
              : existingLoan.facilityReportUrl,
          contactName:
            typeof raw["contactName"] === "string" ? raw["contactName"].trim() || null : existingLoan.contactName,
          contactEmail:
            typeof raw["contactEmail"] === "string" ? raw["contactEmail"].trim() || null : existingLoan.contactEmail,
          exhibitionTitle:
            typeof raw["exhibitionTitle"] === "string"
              ? raw["exhibitionTitle"].trim() || null
              : existingLoan.exhibitionTitle,
          purpose: typeof raw["purpose"] === "string" ? raw["purpose"].trim() || null : existingLoan.purpose,
          specialConditions:
            typeof raw["specialConditions"] === "string"
              ? raw["specialConditions"].trim() || null
              : existingLoan.specialConditions,
          courierRequired:
            typeof raw["courierRequired"] === "boolean" ? raw["courierRequired"] : existingLoan.courierRequired,
          artworkIdsJson: hasNewArtworkIds
            ? allLoanArtIds.length > 1
              ? JSON.stringify(allLoanArtIds)
              : null
            : existingLoan.artworkIdsJson,
          updatedAt: new Date(),
        })
        .where(eq(loansTable.id, params.data.id))
        .returning();

      if (hasNewArtworkIds) {
        await tx.delete(loanObjectsTable).where(eq(loanObjectsTable.loanId, row!.id));
        if (allLoanArtIds.length > 0) {
          await tx
            .insert(loanObjectsTable)
            .values(allLoanArtIds.map((artId) => ({ loanId: row!.id, artworkId: artId })))
            .onConflictDoNothing();
        }
      }

      // F04 + G7 + H7: Execute location movement, status update, and Exit/Entry receipts across ALL objects in loan_objects
      const targetArtIds = allLoanArtIds.length > 0 ? allLoanArtIds : [row!.artworkId];
      const targetArts = await tx
        .select({
          id: artworksTable.id,
          currentLocationId: artworksTable.currentLocationId,
          normalLocationId: artworksTable.normalLocationId,
        })
        .from(artworksTable)
        .where(inArray(artworksTable.id, targetArtIds));

      const movement: LoanMovement = { tx, req, raw, row: row!, targetArtIds, targetArts, todayDate, actorName };
      if (row!.loanType === "loan_out" && nextStatus === "active" && existingLoan.status !== "active") {
        await dispatchLoanOut(movement);
      } else if (row!.loanType === "loan_out" && nextStatus === "returned" && existingLoan.status !== "returned") {
        await returnLoanOut(movement);
      } else if (row!.loanType === "loan_in" && nextStatus === "active" && existingLoan.status !== "active") {
        await receiveLoanIn(movement);
      } else if (row!.loanType === "loan_in" && nextStatus === "returned" && existingLoan.status !== "returned") {
        await returnLoanIn(movement);
      }

      if(nextStatus==="returned" && existingLoan.status!=="returned"){
        if (row!.loanType === "loan_in")
          for (const receipt of await releaseForeignReceipts(tx, row!, targetArtIds))
            await recordAuditEvent({ req, tx, procedure: "Object Entry", action: "RECEIPT_UNLINKED_FOR_REVIEW", entityType: "entry_exit", entityId: receipt.id, summary: `${receipt.reference} was not closed with loan ${row!.loanNumber}: ${receipt.doubt}. It was left open for review.` });
        await tx.update(entryExitsTable).set({status:'returned',returnDate:todayDate,updatedAt:new Date()})
          .where(and(eq(entryExitsTable.sourceLoanId,row!.id),inArray(entryExitsTable.status,['received','dispatched','open'])));
      }
      await recordAuditEvent({
        req,
        tx,
        procedure: row!.loanType === "loan_in" ? "Loans In" : "Loans Out",
        action: isActiveAmendment ? "LOAN_ACTIVE_AMENDMENT" : "UPDATE_LOAN",
        entityType: "loan",
        entityId: row!.id,
        summary: isActiveAmendment
          ? `Governed amendment on active loan ${row!.loanNumber}: ${amendmentReason}`
          : `Updated loan ${row!.loanNumber} status to ${row!.status} (${targetArtIds.length} object${targetArtIds.length > 1 ? "s" : ""}).`,
        details: isActiveAmendment
          ? {
              amendmentReason,
              previousTerms: {
                startDate: existingLoan.startDate,
                endDate: existingLoan.endDate,
                institutionName: existingLoan.institutionName,
                insuranceValueAed: existingLoan.insuranceValueAed,
                currency: existingLoan.currency,
              },
              updatedTerms: {
                startDate: row!.startDate,
                endDate: row!.endDate,
                institutionName: row!.institutionName,
                insuranceValueAed: row!.insuranceValueAed,
                currency: row!.currency,
              },
            }
          : (body.data as Record<string, unknown>),
      });

      return row!;
    });

    const artMap = await getArtworkLookupMap([updated.artworkId]);
    const art = artMap.get(updated.artworkId);

    res.json({
      ...updated,
      artworkTitle: art?.title ?? null,
      accessionNumber: art?.accessionNumber ?? null,
      createdAt: updated.createdAt.toISOString(),
    });
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string; receipts?: unknown } | null;
    if (e?.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
      res.status(e.statusCode).json({ error: e.message ?? "Bad request", code: e.code, receipts: e.receipts });
      return;
    }
    next(err);
  }
});

export default router;
