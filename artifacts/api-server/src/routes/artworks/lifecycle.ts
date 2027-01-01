import { Router, type IRouter } from "express";
import { formatArtworkRow, locationNames } from "../../lib/artwork-row";
import { approval, lockedWork, requireClearCustody } from "../../lib/disposal";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, artworksTable, loansTable, loanObjectsTable } from "@workspace/db";
import { GetArtworkParams } from "@workspace/api-zod";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { invalidateReview, nameRightsActor } from "../../lib/publication-policy";
import { isPgUniqueViolation } from "./shared";
import { numberInUse } from "../../lib/register-number";

const router: IRouter = Router();

// F4: Formal Deaccession & Disposal workflow (Super Admin and Registrar only; annotates register, never deletes)
router.post("/artworks/:id/deaccession", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const role = req.operator?.user.role;
    if (role !== "super_admin" && role !== "registrar") {
      res.status(403).json({
        error: "Only Super Admin or Registrar roles may execute a formal deaccession.",
        code: "FORBIDDEN",
      });
      return;
    }

    const params = GetArtworkParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid artwork ID." });
      return;
    }

    const b = (req.body ?? {}) as Record<string, unknown>;
    const reason = typeof b["reason"] === "string" ? b["reason"].trim() : "";
    const approvedBy = typeof b["approvedBy"] === "string" ? b["approvedBy"].trim() : "";
    const approvalDate = typeof b["approvalDate"] === "string" ? b["approvalDate"].trim() : "";
    const minuteReference = typeof b["minuteReference"] === "string" ? b["minuteReference"].trim() : "";
    const disposalMethod = typeof b["disposalMethod"] === "string" ? b["disposalMethod"].trim() : "";
    const recipient = typeof b["recipient"] === "string" ? b["recipient"].trim() : "";
    const parsed=approval.safeParse({reason,approvedBy,approvalDate,minuteReference,method:disposalMethod,recipient:recipient||undefined});
    if(!parsed.success){res.status(400).json({error:"Provide the governing decision, reference, method and a valid non-future approval date.",code:"VALIDATION_ERROR"});return;}
    const updated = await db.transaction(async (tx) => {
      const existing=await lockedWork(tx,params.data.id);

      if (existing.legalStatus === "deaccessioned" || existing.status === "deaccessioned") {
        throw Object.assign(
          new Error("This artwork has already been formally deaccessioned."),
          { statusCode: 409, code: "ALREADY_DEACCESSIONED" },
        );
      }

      if (!existing.accessionNumber?.trim() || existing.numberType!=="accession" || existing.legalStatus !== "permanent_collection") {
        throw Object.assign(
          new Error("Only permanent accessioned collection records may be formally deaccessioned."),
          { statusCode: 409, code: "NOT_PERMANENT_ACCESSION" },
        );
      }

      await requireClearCustody(tx,existing);

      const annotation = `[Deaccessioned ${approvalDate} | Method: ${disposalMethod} | Approved by: ${approvedBy} (Ref: ${minuteReference})${recipient ? ` | Recipient: ${recipient}` : ""} | Reason: ${reason}]`;
      const nextNotes = existing.curatorialNotes ? `${existing.curatorialNotes}\n\n${annotation}` : annotation;

      await invalidateReview(tx, [existing.id], req, "deaccessioned");
      const [row] = await tx
        .update(artworksTable)
        .set({
          status: "deaccessioned",
          legalStatus: "deaccessioned",
          custodyRecord: JSON.stringify(parsed.data),
          isPublished: false,
          curatorialNotes: nextNotes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(artworksTable.id, existing.id),
            isNull(artworksTable.deletedAt),
            eq(artworksTable.legalStatus, "permanent_collection"),
          ),
        )
        .returning();

      if (!row) {
        throw Object.assign(
          new Error("Artwork state changed concurrently; deaccession aborted."),
          { statusCode: 409, code: "STATE_CONFLICT" },
        );
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: "Deaccessioning & Disposal",
        action: "DEACCESSION",
        entityType: "artwork",
        entityId: existing.id,
        summary: `Formally deaccessioned ${existing.accessionNumber} (${existing.title}) via ${disposalMethod} (Ref: ${minuteReference}).`,
        details: {
          previousStatus: existing.status,
          previousLegalStatus: existing.legalStatus,
          previousLocationId: existing.currentLocationId,
          reason,
          approvedBy,
          approvalDate,
          minuteReference,
          disposalMethod,
          recipient: recipient || null,
        },
      });

      return row;
    });

    const locMap = await locationNames([updated.normalLocationId, updated.currentLocationId]);
    res.json(formatArtworkRow(updated, locMap, Boolean(req.operator?.permissions.canViewValuations)));
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode === 404 || e.statusCode === 409) {
      res.status(e.statusCode).json({ error: e.message, code: e.code });
      return;
    }
    next(err);
  }
});

router.delete("/artworks/:id", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const params = GetArtworkParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid artwork ID." });
      return;
    }

    const archived = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: artworksTable.id,
          objectNumber: artworksTable.objectNumber,
          accessionNumber: artworksTable.accessionNumber,
          legalStatus: artworksTable.legalStatus,
          title: artworksTable.title,
        })
        .from(artworksTable)
        .where(and(eq(artworksTable.id, params.data.id), isNull(artworksTable.deletedAt)))
        .for("update");

      if (!existing) {
        throw Object.assign(new Error("Artwork record not found."), { statusCode: 404, code: "NOT_FOUND" });
      }

      if (
        existing.accessionNumber !== null ||
        existing.legalStatus === "permanent_collection" ||
        existing.legalStatus === "deaccessioned"
      ) {
        throw Object.assign(
          new Error(
            "Accessioned and deaccessioned records must remain in the permanent accession register and cannot be deleted.",
          ),
          { statusCode: 403, code: "ACCESSION_REGISTER_PROTECTED" },
        );
      }

      const activeLoans = await tx
        .select({ id: loansTable.id })
        .from(loanObjectsTable)
        .innerJoin(loansTable, eq(loanObjectsTable.loanId, loansTable.id))
        .where(
          and(
            eq(loanObjectsTable.artworkId, existing.id),
            inArray(loansTable.status, ["requested", "approved", "in_transit", "active", "overdue"]),
          ),
        );
      if (activeLoans.length > 0) {
        throw Object.assign(
          new Error("Cannot archive artwork while linked to an active or pending loan."),
          { statusCode: 409, code: "ACTIVE_LOAN_CONFLICT" },
        );
      }

      await nameRightsActor(tx, req, "archived");
      const [row] = await tx
        .update(artworksTable)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(artworksTable.id, existing.id),
            isNull(artworksTable.deletedAt),
            isNull(artworksTable.accessionNumber),
            sql`${artworksTable.legalStatus} NOT IN ('permanent_collection', 'deaccessioned')`,
          ),
        )
        .returning();

      if (!row) {
        throw Object.assign(
          new Error("Artwork became accessioned or changed concurrently; archive blocked."),
          { statusCode: 403, code: "ACCESSION_REGISTER_PROTECTED" },
        );
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: "Deaccession & Disposal",
        action: "ARCHIVE",
        entityType: "artwork",
        entityId: row.id,
        summary: `Archived record ${row.accessionNumber ?? row.objectNumber} (${row.title}) from active register.`,
      });

      return row;
    });

    res.json({ deleted: true, id: archived.id });
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode === 403 || e.statusCode === 404 || e.statusCode === 409) {
      res.status(e.statusCode).json({ error: e.message, code: e.code });
      return;
    }
    next(err);
  }
});

// F3: Dedicated Super Admin renumber action (preserves previous number in otherNumbers + full audit trail)
router.post("/artworks/:id/renumber", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    if (req.operator?.user.role !== "super_admin") {
      res.status(403).json({ error: "Only Super Admin may renumber an object.", code: "FORBIDDEN" });
      return;
    }
    const params = GetArtworkParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid artwork ID." });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    const newNumber = typeof b["newNumber"] === "string" ? b["newNumber"].trim().toUpperCase() : "";
    const reason = typeof b["reason"] === "string" ? b["reason"].trim() : "";
    if (!newNumber || !reason) {
      res.status(400).json({ error: "Both newNumber and reason are required.", code: "VALIDATION_ERROR" });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(artworksTable)
        .where(and(eq(artworksTable.id, params.data.id), isNull(artworksTable.deletedAt)))
        .for("update");
      if (!existing) {
        throw Object.assign(new Error("Artwork record not found."), { statusCode: 404, code: "NOT_FOUND" });
      }

      const prevNum = existing.accessionNumber ?? existing.objectNumber;
      if (newNumber === prevNum.toUpperCase()) {
        throw Object.assign(new Error("That is already the number of this record."), { statusCode: 409, code: "NUMBER_UNCHANGED" });
      }
      if (await numberInUse(tx, newNumber, existing.id)) {
        throw Object.assign(new Error("That number already belongs, or once belonged, to another record."), { statusCode: 409, code: "NUMBER_IN_USE" });
      }
      const nextOther = [existing.otherNumbers, `Previous: ${prevNum}`].filter(Boolean).join("; ");

      const [row] = await tx
        .update(artworksTable)
        .set({
          accessionNumber: existing.accessionNumber ? newNumber : null,
          objectNumber: newNumber,
          otherNumbers: nextOther,
          updatedAt: new Date(),
        })
        .where(eq(artworksTable.id, existing.id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Acquisition & Accessioning",
        action: "RENUMBER_OBJECT",
        entityType: "artwork",
        entityId: existing.id,
        summary: `Renumbered object from ${prevNum} to ${newNumber}. Reason: ${reason}`,
        details: { previousNumber: prevNum, newNumber, reason },
      });

      return row!;
    });

    const locMap = await locationNames([updated.normalLocationId, updated.currentLocationId]);
    res.json(formatArtworkRow(updated, locMap, Boolean(req.operator?.permissions.canViewValuations)));
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode === 404) {
      res.status(404).json({ error: e.message, code: e.code });
      return;
    }
    if (isPgUniqueViolation(err)) {
      res.status(409).json({ error: "That object/accession number is already in use.", code: "DUPLICATE_CONFLICT" });
      return;
    }
    next(err);
  }
});

export default router;
