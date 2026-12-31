import { classificationTerm } from "../../../../../lib/catalogue-vocabulary.mjs";
import { Router, type IRouter } from "express";
import { requireNoOpenArrival } from "../../lib/intake-progress";
import { loanArrival } from "../../lib/arrivals";
import { resolveParty } from "../../lib/counterparty";
import { documentPath, requireLink } from "../../lib/document-policy";
import { organisationCurrency } from "../../lib/organisation-currency";
import { validateDates, initial, change, newReceipt, validateArrival, reject, open, today as todayUtc } from "../../lib/receipt-policy";
import { inspectReceipt } from "../../lib/receipt-evidence";
import { eq } from "drizzle-orm";
import { db, artworksTable, entryExitsTable, entryExitObjectsTable } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { isSafeHttpOrMediaUrl } from "../../lib/validators";
import { parseArtworkIdList, getArtworkLookupMap, generateNextEntryExitRef } from "./shared";

const router: IRouter = Router();

router.get("/entry-exits/next-reference", async (req, res, next) => {
  try {
    const raw = String(req.query["recordType"] || "entry").toLowerCase();
    const recordType = raw === "exit" ? "exit" : "entry";
    const referenceNumber = await generateNextEntryExitRef(recordType);
    res.setHeader("Cache-Control", "no-store");
    res.json({ referenceNumber });
  } catch (err) {
    next(err);
  }
});

router.post("/entry-exits", requirePermission("canManageLoans"), async (req, res, next) => {
  try {
    const parsed = newReceipt.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid entry/exit record fields." });
      return;
    }

    const data = parsed.data;
    const raw = (req.body ?? {}) as Record<string, unknown>;
    const refNum = data.referenceNumber.trim().toUpperCase();
    if (typeof raw["documentUrl"] === "string" && !documentPath.test(raw["documentUrl"])&&!isSafeHttpOrMediaUrl(raw["documentUrl"])) {
      res.status(400).json({
        error: "Document URL must use http://, https://, or an internal /api/media/ path.",
        code: "INVALID_URL",
      });
      return;
    }

    // F07 + F10: Execute optional temporary object creation, entry/exit receipt, join rows, and audit log in ONE transaction
    const itemCount =
      typeof raw["itemCount"] === "number" && Number.isInteger(raw["itemCount"]) && raw["itemCount"] > 0
        ? raw["itemCount"]
        : 1;

    const created = await db.transaction(async (tx) => {
      const orgCurrency=await organisationCurrency(tx);
      let linkedArtworkId = data.artworkId ?? data.artworkIds?.[0] ?? null;
      if (data.recordType === "entry" && !linkedArtworkId && data.createObjectRecord !== false) {

        const [tempObj] = await tx
          .insert(artworksTable)
          .values({
            accessionNumber: null,
            objectNumber: refNum,
            numberType: "entry",
            collectionType: "temporary_deposit",
            itemCount,
            title: data.objectSummary.trim(),
            artistMaker: typeof raw["artistMaker"] === "string" && raw["artistMaker"].trim() ? raw["artistMaker"].trim() : "Unattributed",
            classification: typeof raw["classification"] === "string" && raw["classification"].trim() ? classificationTerm(raw["classification"]) : "Temporary Deposit",
            mediumMaterials: typeof raw["mediumMaterials"] === "string" && raw["mediumMaterials"].trim() ? raw["mediumMaterials"].trim() : "To be inspected",
            valuationCurrency: orgCurrency,
            legalStatus: "temporary_deposit",
            status: "in_storage",
            inventoryVerified: false,
          })
          .returning();
        linkedArtworkId = tempObj!.id;
      }

      await requireLink(req,raw.documentUrl,data.recordType==="entry"?"entry_receipt":"exit_receipt",linkedArtworkId);
      const entryArtIds = parseArtworkIdList(linkedArtworkId, data.artworkIds);
      if (data.recordType === "entry") await requireNoOpenArrival(tx, entryArtIds);
      const evidence=await validateArrival(tx,data,entryArtIds);
      // An arrival on loan says which lender. Other receipts may name one.
      const party = (data.recordType === "entry" && loanArrival(data.reason.trim())) || raw["counterpartyId"] != null
        ? await resolveParty(tx, { id: raw["counterpartyId"], name: data.counterpartyName, locality: raw["counterpartyLocality"], reference: raw["counterpartyReference"], separate: raw["separateCounterparty"] })
        : null;
      const [row] = await tx
        .insert(entryExitsTable)
        .values({
          recordType: data.recordType,
          referenceNumber: refNum,
          artworkId: linkedArtworkId,
          objectSummary: data.objectSummary.trim(),
          counterpartyName: data.counterpartyName.trim(),
          counterpartyId: party?.id ?? null,
          counterpartyBasis: party ? "recorded" : null,
          counterpartyContact: data.counterpartyContact ?? null,
          ownerName: typeof raw["ownerName"] === "string" ? raw["ownerName"].trim() || null : null,
          depositorName: typeof raw["depositorName"] === "string" ? raw["depositorName"].trim() || null : null,
          reason: data.reason.trim(),
          recordedDate: data.recordedDate,
          returnDate: data.returnDate ?? null,
          // J7: Populate authorizedBy from the authenticated user rather than untrusted typed text
          authorizedBy: req.operator?.user.fullName ?? data.authorizedBy.trim(),
          status: data.reason==='deaccession' && data.recordType==='exit'?'closed':initial(data.recordType),
          procedureEvidence:evidence,
          termsAccepted: raw["termsAccepted"] === true,
          liabilityTerms: typeof raw["liabilityTerms"] === "string" ? raw["liabilityTerms"].trim() || null : null,
          riskNotes: typeof raw["riskNotes"] === "string" ? raw["riskNotes"].trim() || null : null,
          signedByCounterparty: typeof raw["signedByCounterparty"] === "string" ? raw["signedByCounterparty"].trim() || null : null,
          signedByStaff: typeof raw["signedByStaff"] === "string" ? raw["signedByStaff"].trim() || null : null,
          signedAt: typeof raw["signedAt"] === "string" ? raw["signedAt"].trim() || null : null,
          documentUrl: typeof raw["documentUrl"] === "string" ? raw["documentUrl"].trim() || null : null,
          artworkIdsJson: Array.isArray(raw["artworkIds"]) ? JSON.stringify(raw["artworkIds"]) : null,
          notes: data.notes ?? null,
        })
        .returning();

      if (entryArtIds.length > 0) {
        await tx
          .insert(entryExitObjectsTable)
          .values(entryArtIds.map((artId) => ({ entryExitId: row!.id, artworkId: artId })))
          .onConflictDoNothing();
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: data.recordType === "entry" ? "Object Entry" : "Object Exit",
        action: data.recordType === "entry" ? "ENTRY_RECEIPT" : "EXIT_RECEIPT",
        entityType: "entry_exit",
        entityId: row!.id,
        summary: `Recorded ${row!.referenceNumber} (${row!.objectSummary}) with ${row!.counterpartyName}.`,
      });

      return row!;
    });

    const artMap = await getArtworkLookupMap([created.artworkId]);
    const art = created.artworkId ? artMap.get(created.artworkId) : undefined;

    res.status(201).json({
      ...created,
      artworkTitle: art?.title ?? null,
      accessionNumber: art?.accessionNumber ?? null,
      createdAt: created.createdAt.toISOString(),
    });
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.code === "RECEIPT_OVERLAP") res.status(409).json({ error: e.message, code: e.code });
    else next(err);
  }
});

// F7 + FRESH-20: Locked, direction-aware Entry & Exit state machine with date validation and terminal immutability
router.patch("/entry-exits/:id", requirePermission("canManageLoans"), async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid entry/exit ID." });
      return;
    }

    const patch=change.safeParse(req.body);
    if(!patch.success)reject('Provide a valid receipt transition.',400);
    const b=patch.data;
    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(entryExitsTable)
        .where(eq(entryExitsTable.id, id))
        .for("update");

      if (!existing) {
        throw Object.assign(new Error("Entry/exit record not found."), { statusCode: 404, code: "NOT_FOUND" });
      }

      validateDates(existing);
      if(!open(existing)||existing.sourceLoanId)reject('Terminal or loan-managed receipts cannot be edited.');
      const nextStatus=b.status??initial(existing.recordType);
      const closing=nextStatus!==initial(existing.recordType);
      let nextReturnDate=b.returnDate===undefined?existing.returnDate:b.returnDate;
      if(nextReturnDate && nextReturnDate<existing.recordedDate)reject('Return cannot precede receipt.',400);
      let proof=existing.procedureEvidence;
      if(closing){
        if(nextReturnDate&&b.returnDate&&nextReturnDate>todayUtc())reject('Actual return date cannot be in the future.',400);
        const review=await inspectReceipt(tx,existing);
        if(!review.outcome||nextStatus!==review.outcome||!review.date)reject(review.message);
        if(b.returnDate&&b.returnDate!==review.date)reject('The date must match the linked procedure.',400);
        if(existing.signedAt&&review.date<existing.signedAt)reject("Completion cannot predate signing.");
        nextReturnDate=review.date;
        proof=JSON.stringify(review.items.map(({registerId,outcome,date,description})=>({registerId,outcome,date,description})));
      }
      const nextNotes=b.notes===undefined?existing.notes:b.notes;
      const [row] = await tx
        .update(entryExitsTable)
        .set({
          status: nextStatus,
          returnDate: nextReturnDate,
          procedureEvidence:proof,
          notes: nextNotes,
        })
        .where(eq(entryExitsTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: existing.recordType === "entry" ? "Object Entry" : "Object Exit",
        action: "UPDATE_ENTRY_EXIT",
        entityType: "entry_exit",
        entityId: id,
        summary: `Updated ${existing.referenceNumber} status from ${existing.status} to ${nextStatus}.`,
        details: {
          previousStatus: existing.status,
          updatedStatus: nextStatus,
          returnDate: nextReturnDate,
        },
      });

      return row!;
    });

    res.json({
      ...updated,
      createdAt: updated.createdAt.toISOString(),
    });
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode === 400 || e.statusCode === 404 || e.statusCode === 409) {
      res.status(e.statusCode).json({ error: e.message, code: e.code });
      return;
    }
    next(err);
  }
});

export default router;
