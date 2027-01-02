import { Router, type IRouter } from "express";
import { formatArtworkRow, locationNames } from "../../lib/artwork-row";
import { lockedWork, requireClearCustody } from "../../lib/disposal";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, artworksTable, loansTable, loanObjectsTable } from "@workspace/db";
import { GetArtworkParams } from "@workspace/api-zod";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { nameRightsActor } from "../../lib/publication-policy";
import { isPgUniqueViolation } from "./shared";
import { numberInUse } from "../../lib/register-number";

const router: IRouter = Router();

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
