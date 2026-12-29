import { Router, type IRouter } from "express";
import { listPage } from "../../lib/page-window";
import { requireLink } from "../../lib/document-policy";
import { organisationCurrency } from "../../lib/organisation-currency";
import { z as receiptSchema } from "@workspace/api-zod";
import { generateNextAccessionNumber } from "../../lib/register-number";
import { eq, sql } from "drizzle-orm";
import { db, acquisitionsTable, artworksTable } from "@workspace/db";
import { open as openReceipt, receiptWorks, reject, lockWorks } from "../../lib/receipt-policy";
import { entryExitsTable } from "@workspace/db";
import { requirePermission } from "../../lib/auth";
import { recordAuditEvent } from "../../lib/audit";
import { today } from "../../lib/calendar-date";

const router: IRouter = Router();

// --- 1. Acquisitions & Proof of Title (F2) ---

router.get("/acquisitions", async (req, res, next) => {
  try {
    const canSeeConfidential = Boolean(req.operator?.permissions.canViewValuations);
    const rows = await listPage(req, res, acquisitionsTable, acquisitionsTable.createdAt);
    res.json(
      rows.map((r) => ({
        ...r,
        ...(canSeeConfidential
          ? {}
          : {
              dueDiligenceNotes: null,
              donorTerms: null,
              fundingSource: null,
              titleDocumentRef: null,titleDocumentType:null,titleTransferDate:null,policyFitNotes:null,proposedByUserId:null,approvedByUserId:null,
              titleDocumentUrl: null,
            }),
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/acquisitions", requirePermission("canManageLoans"), async (req, res, next) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const objectSummary = typeof b["objectSummary"] === "string" ? b["objectSummary"].trim() : "";
    const acquisitionMethod = typeof b["acquisitionMethod"] === "string" ? b["acquisitionMethod"].trim() : "purchase";
    if (!objectSummary) {
      res.status(400).json({ error: "objectSummary is required." });
      return;
    }

    const year = new Date().getFullYear();
    const seqRes = await db.execute<{ nextval: string }>(sql.raw(`SELECT nextval('seq_acq_proposal') AS nextval`));
    const proposalNumber = `ACQ-${year}-${Number((seqRes.rows[0] as { nextval?: string } | undefined)?.nextval ?? 1)}`;

    const created = await db.transaction(async (tx) => {
      await organisationCurrency(tx);
      if(b["entryExitId"]!=null){
        if(typeof b["entryExitId"]!=="number"||!Number.isSafeInteger(b["entryExitId"])||typeof b["artworkId"]!=="number")reject('Link the receipt and an individual work.',400);
        const [receipt]=await tx.select().from(entryExitsTable).where(eq(entryExitsTable.id,b["entryExitId"])).for('update');
        if(!receipt||receipt.recordType!=='entry'||!openReceipt(receipt)||receipt.sourceLoanId||!(await receiptWorks(tx,receipt)).some(w=>w.id===b["artworkId"]&&!w.ownerReturn&&!w.accessionNumber))reject('Proposal must match an outstanding receipt work.');
      }
      if(typeof b.artworkId==='number'){
        if(!receiptSchema.int().positive().max(2147483647).safeParse(b.artworkId).success)reject('Invalid acquisition work.',400);
        const [work]=await lockWorks(tx,[b.artworkId]);
        if(work?.ownerReturn)reject('This work was returned to its owner.');
        const conflict=await tx.execute(sql`SELECT 1 FROM entry_exits e WHERE e.id IS DISTINCT FROM ${b.entryExitId??null}::int AND e.status IN ('received','open','dispatched') AND (e.artwork_id=${b.artworkId} OR e.artwork_ids_json::jsonb @> jsonb_build_array(${b.artworkId}::int) OR EXISTS(SELECT 1 FROM entry_exit_objects j WHERE j.entry_exit_id=e.id AND j.artwork_id=${b.artworkId})) LIMIT 1`);
        if(conflict.rows.length)reject('Create the acquisition from the linked receipt.');
        if(b.entryExitId!=null&&(await tx.execute(sql`SELECT 1 FROM acquisitions WHERE artwork_id=${b.artworkId} AND status<>'rejected' LIMIT 1`)).rows.length)reject('A proposal exists for this object.');
      }
      const [row] = await tx
        .insert(acquisitionsTable)
        .values({
          proposalNumber,
          entryExitId: typeof b["entryExitId"] === "number" ? b["entryExitId"] : null,
          artworkId: typeof b["artworkId"] === "number" ? b["artworkId"] : null,
          objectSummary,
          proposedBy: req.operator?.user.fullName ?? "Registrar",
          proposedByUserId: req.operator?.user.id ?? null,
          acquisitionMethod,
          policyFitNotes: typeof b["policyFitNotes"] === "string" ? b["policyFitNotes"].trim() : null,
          dueDiligenceNotes: typeof b["dueDiligenceNotes"] === "string" ? b["dueDiligenceNotes"].trim() : null,
          donorTerms: typeof b["donorTerms"] === "string" ? b["donorTerms"].trim() : null,
          fundingSource: typeof b["fundingSource"] === "string" ? b["fundingSource"].trim() : null,
          status: "proposed",
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Acquisition & Accessioning",
        action: "PROPOSE_ACQUISITION",
        entityType: "acquisition",
        entityId: row!.id,
        summary: `Created acquisition proposal ${row!.proposalNumber} for ${objectSummary}.`,
      });

      return row!;
    });

    res.status(201).json({
      ...created,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/acquisitions/:id", requirePermission("canManageLoans"), async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid acquisition ID." });
      return;
    }

    const b = (req.body ?? {}) as Record<string, unknown>;
    const actorName = req.operator?.user.fullName ?? "Registrar";
    const actorId = req.operator?.user.id ?? null;
    const actorRole = req.operator?.user.role;

    // R02: Lock acquisition row inside a single transaction, reject edits on terminal states, and audit atomically
    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(acquisitionsTable)
        .where(eq(acquisitionsTable.id, id))
        .for("update")
        .limit(1);

      if (!existing) {
        throw Object.assign(new Error("Acquisition proposal not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      await requireLink(req,b.titleDocumentUrl,"title_transfer",existing.artworkId);
      if (existing.status === "accessioned" || existing.status === "rejected") {
        throw Object.assign(
          new Error(`Acquisition ${existing.proposalNumber} is terminal (${existing.status}) and its evidence cannot be modified.`),
          { statusCode: 409, code: "TERMINAL_RECORD_IMMUTABLE" },
        );
      }

      // R4-03 (F02): Permit controlled reset back to 'proposed' from 'approved' or 'title_evidenced'
      // so material amendments require fresh second-person re-approval.
      const ALLOWED_TRANSITIONS: Record<string, Set<string>> = {
        proposed: new Set(["approved", "rejected"]),
        approved: new Set(["title_evidenced", "proposed", "rejected"]),
        title_evidenced: new Set(["proposed", "rejected"]),
        rejected: new Set(),
        accessioned: new Set(),
      };
      const nextStatus = typeof b["status"] === "string" ? b["status"].trim() : existing.status;
      if (nextStatus !== existing.status) {
        const allowed = ALLOWED_TRANSITIONS[existing.status] ?? new Set();
        if (!allowed.has(nextStatus)) {
          throw Object.assign(
            new Error(`Cannot transition acquisition from '${existing.status}' to '${nextStatus}'.`),
            { statusCode: 400, code: "INVALID_STATUS_TRANSITION" },
          );
        }
      }

      // R4-03 (F02): Overwriting approved policy/due-diligence/donor terms OR replacing already-filed title evidence
      // in EITHER 'approved' or 'title_evidenced' state requires resetting status to 'proposed' for re-approval
      // (populating initial post-approval title deed while in 'approved' is allowed once).
      const overwritesExisting = (field: string, currentVal: string | null) =>
        typeof b[field] === "string" &&
        b[field].trim() !== (currentVal ?? "") &&
        Boolean(currentVal && currentVal.trim().length > 0);
      const materialChanged =
        (typeof b["policyFitNotes"] === "string" && b["policyFitNotes"].trim() !== (existing.policyFitNotes ?? "")) ||
        (typeof b["dueDiligenceNotes"] === "string" && b["dueDiligenceNotes"].trim() !== (existing.dueDiligenceNotes ?? "")) ||
        (typeof b["donorTerms"] === "string" && b["donorTerms"].trim() !== (existing.donorTerms ?? "")) ||
        overwritesExisting("titleDocumentType", existing.titleDocumentType) ||
        overwritesExisting("titleDocumentRef", existing.titleDocumentRef) ||
        overwritesExisting("titleDocumentUrl", existing.titleDocumentUrl) ||
        overwritesExisting("titleTransferDate", existing.titleTransferDate);
      if ((existing.status === "approved" || existing.status === "title_evidenced") && materialChanged && nextStatus !== "proposed") {
        throw Object.assign(
          new Error("Modifying approved policy/due-diligence/donor terms or replacing filed title evidence requires resetting status to 'proposed' for re-approval."),
          { statusCode: 409, code: "REAPPROVAL_REQUIRED" },
        );
      }

      const isResetting = nextStatus === "proposed" && existing.status !== "proposed";
      const isMaterialEditWhileProposed = existing.status === "proposed" && nextStatus === "proposed" && materialChanged;
      const isApproving = nextStatus === "approved" && !existing.approvedBy;
      let approvedBy = nextStatus === "proposed" ? null : existing.approvedBy;
      let approvedByUserId = nextStatus === "proposed" ? null : existing.approvedByUserId;
      let approvalDate = nextStatus === "proposed" ? null : existing.approvalDate;
      // R5-03 & R6-09: Track the amending actor as proposer on reset OR material edit in proposed state so they cannot self-approve their own revision
      const nextProposedBy = isResetting || isMaterialEditWhileProposed ? actorName : existing.proposedBy;
      const nextProposedByUserId = isResetting || isMaterialEditWhileProposed ? actorId : existing.proposedByUserId;
      let rejectedBy = existing.rejectedBy;
      let rejectedAt = existing.rejectedAt;

      if (isApproving) {
        if (materialChanged) {
          throw Object.assign(
            new Error("Cannot modify material acquisition terms in the same request as approval. Save amended terms as 'proposed' first so an independent actor can review and approve them."),
            { statusCode: 409, code: "MATERIAL_EDIT_CANNOT_SELF_APPROVE" },
          );
        }
        if (actorRole !== "super_admin" && actorRole !== "registrar") {
          throw Object.assign(
            new Error("Only Super Admin or Registrar roles may approve an acquisition proposal."),
            { statusCode: 403, code: "FORBIDDEN" },
          );
        }
        const isSelf =
          existing.proposedByUserId != null && actorId != null
            ? existing.proposedByUserId === actorId
            : existing.proposedBy.trim().toLowerCase() === actorName.trim().toLowerCase();
        if (isSelf) {
          throw Object.assign(
            new Error("An acquisition proposal cannot be approved by the same person who proposed it."),
            { statusCode: 403, code: "SELF_APPROVAL_FORBIDDEN" },
          );
        }
        approvedBy = actorName;
        approvedByUserId = actorId;
        approvalDate =
          typeof b["approvalDate"] === "string" && b["approvalDate"].trim()
            ? b["approvalDate"].trim()
            : today();
      }

      if (nextStatus === "rejected" && existing.status !== "rejected") {
        rejectedBy = actorName;
        rejectedAt = today();
      }

      const [row] = await tx
        .update(acquisitionsTable)
        .set({
          status: nextStatus,
          proposedBy: nextProposedBy,
          proposedByUserId: nextProposedByUserId,
          approvedBy,
          approvedByUserId,
          approvalDate,
          rejectedBy,
          rejectedAt,
          policyFitNotes: typeof b["policyFitNotes"] === "string" ? b["policyFitNotes"].trim() : existing.policyFitNotes,
          dueDiligenceNotes: typeof b["dueDiligenceNotes"] === "string" ? b["dueDiligenceNotes"].trim() : existing.dueDiligenceNotes,
          titleDocumentType: typeof b["titleDocumentType"] === "string" ? b["titleDocumentType"].trim() : existing.titleDocumentType,
          titleDocumentRef: typeof b["titleDocumentRef"] === "string" ? b["titleDocumentRef"].trim() : existing.titleDocumentRef,
          titleDocumentUrl: typeof b["titleDocumentUrl"] === "string" ? b["titleDocumentUrl"].trim() : existing.titleDocumentUrl,
          titleTransferDate: typeof b["titleTransferDate"] === "string" ? b["titleTransferDate"].trim() : existing.titleTransferDate,
          donorTerms: typeof b["donorTerms"] === "string" ? b["donorTerms"].trim() : existing.donorTerms,
          updatedAt: new Date(),
        })
        .where(eq(acquisitionsTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Acquisition & Accessioning",
        action: "UPDATE_ACQUISITION",
        entityType: "acquisition",
        entityId: id,
        summary: `Updated acquisition ${existing.proposalNumber} (${existing.status} -> ${nextStatus}).`,
      });

      return row!;
    });

    res.json({
      ...updated,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({ error: e.message, code: e.code });
      return;
    }
    next(err);
  }
});

/**
 * F2: Formal accessioning gate. Only allocates a permanent YYYY.N accession number once
 * governing approval AND written proof of title transfer are recorded.
 */
router.post("/acquisitions/:id/accession", requirePermission("canManageLoans"), async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid acquisition ID." });
      return;
    }

    const b = (req.body ?? {}) as Record<string, unknown>;

    // F02 + F10: Execute entire accession check, FOR UPDATE lock, number allocation, artwork/proposal update, and audit log in ONE transaction
    const result = await db.transaction(async (tx) => {
      const [acq] = await tx
        .select()
        .from(acquisitionsTable)
        .where(eq(acquisitionsTable.id, id))
        .for("update")
        .limit(1);

      if (!acq) {
        throw Object.assign(new Error("Acquisition proposal not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      if (acq.status === "accessioned") {
        throw Object.assign(new Error("This acquisition proposal has already been accessioned."), {
          statusCode: 409,
          code: "ALREADY_ACCESSIONED",
        });
      }
      if (acq.status !== "title_evidenced") {
        throw Object.assign(
          new Error(`Acquisition must be in 'title_evidenced' status before accessioning (current status: '${acq.status}').`),
          { statusCode: 400, code: "INVALID_ACQUISITION_STATUS" },
        );
      }
      if (!acq.approvedBy || !acq.approvalDate) {
        throw Object.assign(
          new Error("Acquisition must be formally approved (approvedBy and approvalDate) before accessioning."),
          { statusCode: 400, code: "APPROVAL_REQUIRED" },
        );
      }
      if (!acq.titleTransferDate || !acq.titleDocumentType || (!acq.titleDocumentUrl && !acq.titleDocumentRef)) {
        throw Object.assign(
          new Error(
            "Written proof of title transfer (titleDocumentType, titleTransferDate, and either titleDocumentUrl or archival titleDocumentRef) is required before accessioning.",
          ),
          { statusCode: 400, code: "TITLE_EVIDENCE_REQUIRED" },
        );
      }

      if(acq.entryExitId){
        const [receipt]=await tx.select().from(entryExitsTable).where(eq(entryExitsTable.id,acq.entryExitId)).for('update');
        if(!receipt||receipt.recordType!=='entry'||!openReceipt(receipt)||receipt.sourceLoanId||!acq.titleTransferDate||!receiptSchema.iso.date().safeParse(acq.titleTransferDate).success||acq.titleTransferDate<(receipt.signedAt??receipt.recordedDate)||acq.titleTransferDate>new Date().toISOString().slice(0,10)||!(await receiptWorks(tx,receipt)).some(w=>w.id===acq.artworkId&&!w.ownerReturn))reject('Accession and transfer date must match an open entry receipt.');
      }
      if (acq.artworkId) {
        const [linkedArt] = await tx
          .select({ accessionNumber: artworksTable.accessionNumber, deletedAt: artworksTable.deletedAt, ownerReturn:artworksTable.ownerReturn })
          .from(artworksTable)
          .where(eq(artworksTable.id, acq.artworkId))
          .for("update")
          .limit(1);
        if (!linkedArt || linkedArt.deletedAt || linkedArt.ownerReturn) {
          throw Object.assign(new Error("Linked object record does not exist or has been archived."), {
            statusCode: 400,
            code: "INVALID_LINKED_OBJECT",
          });
        }
        if (linkedArt.accessionNumber) {
          throw Object.assign(new Error(`Linked object already holds accession number ${linkedArt.accessionNumber}.`), {
            statusCode: 409,
            code: "ALREADY_ACCESSIONED",
          });
        }
      }

      // Transaction-scoped advisory lock prevents concurrent accession number collisions
      const year = new Date().getFullYear();
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${year}, 41001)`);
      const newAccessionNumber = await generateNextAccessionNumber(year,tx);

      const title = typeof b["title"] === "string" && b["title"].trim() ? b["title"].trim() : acq.objectSummary;
      const artistMaker = typeof b["artistMaker"] === "string" && b["artistMaker"].trim() ? b["artistMaker"].trim() : "Unknown";
      const classification = typeof b["classification"] === "string" && b["classification"].trim() ? b["classification"].trim() : "Painting";
      const mediumMaterials = typeof b["mediumMaterials"] === "string" && b["mediumMaterials"].trim() ? b["mediumMaterials"].trim() : "To be catalogued";

      const orgCurrency=await organisationCurrency(tx);
      let artworkId = acq.artworkId;
      if (artworkId) {
        const [existingArt] = await tx
          .select({ objectNumber: artworksTable.objectNumber, otherNumbers: artworksTable.otherNumbers })
          .from(artworksTable)
          .where(eq(artworksTable.id, artworkId))
          .limit(1);
        const prevOther = [existingArt?.otherNumbers, existingArt?.objectNumber].filter(Boolean).join("; ");
        await tx
          .update(artworksTable)
          .set({
            accessionNumber: newAccessionNumber,
            objectNumber: newAccessionNumber,
            numberType: "accession",
            collectionType: "permanent_collection",
            legalStatus: "permanent_collection",
            acquisitionMethod: acq.acquisitionMethod,
            acquisitionDate: acq.titleTransferDate,
            otherNumbers: prevOther || null,
            updatedAt: new Date(),
          })
          .where(eq(artworksTable.id, artworkId));
      } else {

        const [createdArt] = await tx
          .insert(artworksTable)
          .values({
            accessionNumber: newAccessionNumber,
            objectNumber: newAccessionNumber,
            numberType: "accession",
            collectionType: "permanent_collection",
            title,
            artistMaker,
            classification,
            mediumMaterials,
            valuationCurrency: orgCurrency,
            acquisitionMethod: acq.acquisitionMethod,
            acquisitionDate: acq.titleTransferDate,
            legalStatus: "permanent_collection",
            status: "in_storage",
            inventoryVerified: false,
          })
          .returning();
        artworkId = createdArt!.id;
      }

      const [updatedAcq] = await tx
        .update(acquisitionsTable)
        .set({
          artworkId,
          status: "accessioned",
          updatedAt: new Date(),
        })
        .where(eq(acquisitionsTable.id, acq.id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Acquisition & Accessioning",
        action: "ACCESSION_FROM_ACQUISITION",
        entityType: "artwork",
        entityId: artworkId,
        summary: `Formally accessioned ${newAccessionNumber} from ${acq.proposalNumber} (Title: ${acq.titleDocumentType}, Ref: ${acq.titleDocumentRef || acq.titleDocumentUrl}, ${acq.titleTransferDate}).`,
      });

      return { updatedAcq: updatedAcq!, artworkId, accessionNumber: newAccessionNumber };
    });

    res.status(201).json(result);
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string } | null;
    if (e?.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
      res.status(e.statusCode).json({ error: e.message ?? "Bad request", code: e.code });
      return;
    }
    next(err);
  }
});

export default router;
