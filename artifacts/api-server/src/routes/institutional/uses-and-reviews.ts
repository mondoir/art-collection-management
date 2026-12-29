import { Router, type IRouter } from "express";
import { listPage } from "../../lib/page-window";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import { db, artworksTable, collectionUsesTable, collectionReviewsTable, loansTable, loanObjectsTable } from "@workspace/db";
import { requirePermission } from "../../lib/auth";
import { withArtworkLabels } from "../../lib/artwork-labels";
import { recordAuditEvent } from "../../lib/audit";
import { isCalendarDate, today } from "../../lib/calendar-date";
import { isoDateField, optTrimmed, USE_TRANSITIONS, REVIEW_TRANSITIONS, validateTransition, getArtworkStatus, TERMINAL_STATES } from "./shared";

const router: IRouter = Router();

// --- 1. Use of Collections (F16, J1, J3, J8) ---

const createUseSchema = z.object({
  artworkId: z.coerce.number().int().positive(),
  useType: z.enum(["exhibition", "research", "photography", "handling", "publication", "education", "other"]),
  requesterName: z.string().trim().min(1),
  requesterOrg: optTrimmed,
  purpose: z.string().trim().min(1),
  startDate: isoDateField,
  endDate: isoDateField,
  restrictions: optTrimmed,
  outputNotes: optTrimmed,
});

const patchUseSchema = z.object({
  status: z.enum(["requested", "approved", "in_progress", "completed", "cancelled"]).optional(),
  outputNotes: optTrimmed,
  restrictions: optTrimmed,
});

router.get("/collection-uses", async (req, res, next) => {
  try {
    const rows = await listPage(req, res, collectionUsesTable, collectionUsesTable.createdAt);
    res.json(await withArtworkLabels(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() }))));
  } catch (err) {
    next(err);
  }
});

router.post("/collection-uses", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const parsed = createUseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid collection use payload.", code: "VALIDATION_ERROR" });
      return;
    }
    const { artworkId, useType, requesterName, requesterOrg, purpose, startDate, endDate, restrictions, outputNotes } = parsed.data;
    if (!isCalendarDate(startDate) || !isCalendarDate(endDate)) {
      res.status(400).json({ error: "startDate and endDate must be valid calendar dates (YYYY-MM-DD).", code: "INVALID_DATE" });
      return;
    }
    if (endDate < startDate) {
      res.status(400).json({ error: "endDate must be on or after startDate.", code: "INVALID_DATE_RANGE" });
      return;
    }

    // P0-A + F16: Lock the artwork row inside one transaction BEFORE running loan/use overlap checks
    const created = await db.transaction(async (tx) => {
      const [targetArt] = await tx
        .select({ id: artworksTable.id, status: artworksTable.status, deletedAt: artworksTable.deletedAt })
        .from(artworksTable)
        .where(and(eq(artworksTable.id, artworkId), isNull(artworksTable.deletedAt)))
        .for("update")
        .limit(1);

      if (!targetArt) {
        throw Object.assign(new Error(`Artwork #${artworkId} does not exist.`), { statusCode: 400, code: "ARTWORK_NOT_FOUND" });
      }
      if (targetArt.status === "deaccessioned" || targetArt.status === "returned_to_lender") {
        throw Object.assign(
          new Error(`Artwork #${artworkId} is no longer in institutional care (${targetArt.status}) and cannot be booked for use.`),
          { statusCode: 409, code: "CUSTODY_LOCKED" },
        );
      }

      const directLoans = await tx.select().from(loansTable).where(eq(loansTable.artworkId, artworkId));
      const joinedLoans = await tx
        .select({ loanId: loanObjectsTable.loanId })
        .from(loanObjectsTable)
        .where(eq(loanObjectsTable.artworkId, artworkId));
      const existingUses = await tx.select().from(collectionUsesTable).where(eq(collectionUsesTable.artworkId, artworkId));

      const seenLoanIds = new Set(directLoans.map((l) => l.id));
      const extraLoanIds = Array.from(new Set(joinedLoans.map((j) => j.loanId))).filter((id) => !seenLoanIds.has(id));
      const extraLoans =
        extraLoanIds.length > 0 ? await tx.select().from(loansTable).where(inArray(loansTable.id, extraLoanIds)) : [];

      const loanConflict = [...directLoans, ...extraLoans].find(
        (l) => l.status !== "returned" && l.status !== "cancelled" && l.startDate <= endDate && l.endDate >= startDate,
      );
      if (loanConflict) {
        throw Object.assign(
          new Error(`Artwork is already booked under loan ${loanConflict.loanNumber} (${loanConflict.startDate} to ${loanConflict.endDate}).`),
          { statusCode: 409, code: "USE_LOAN_CONFLICT" },
        );
      }

      const useConflict = existingUses.find(
        (u) => u.status !== "completed" && u.status !== "cancelled" && u.startDate <= endDate && u.endDate >= startDate,
      );
      if (useConflict) {
        throw Object.assign(
          new Error(`Artwork already has an overlapping use booking ${useConflict.useNumber} (${useConflict.startDate} to ${useConflict.endDate}).`),
          { statusCode: 409, code: "USE_CONFLICT" },
        );
      }

      const year = new Date().getFullYear();
      const seqRes = await tx.execute<{ nextval: string }>(sql.raw(`SELECT nextval('seq_collection_use') AS nextval`));
      const useNumber = `USE-${year}-${Number((seqRes.rows[0] as { nextval?: string } | undefined)?.nextval ?? 1)}`;

      const [row] = await tx
        .insert(collectionUsesTable)
        .values({
          useNumber,
          artworkId,
          useType,
          requesterName,
          requesterOrg: requesterOrg || null,
          purpose,
          startDate,
          endDate,
          status: "requested",
          requestedByUserId: req.operator?.user.id ?? null,
          restrictions: restrictions || null,
          outputNotes: outputNotes || null,
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Use of Collections",
        action: "REQUEST_USE",
        entityType: "collection_use",
        entityId: row!.id,
        summary: `Logged collection use booking ${useNumber} (${useType}) for artwork #${artworkId}.`,
      });
      return row!;
    });

    res.status(201).json({ ...created, createdAt: created.createdAt.toISOString(), updatedAt: created.updatedAt.toISOString() });
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({ error: e.message, code: e.code });
      return;
    }
    next(err);
  }
});

router.patch("/collection-uses/:id", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid collection use ID.", code: "VALIDATION_ERROR" });
      return;
    }
    const parsed = patchUseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid status or payload.", code: "INVALID_STATUS_TRANSITION" });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(collectionUsesTable).where(eq(collectionUsesTable.id, id)).for("update").limit(1);
      if (!existing) {
        throw Object.assign(new Error("Collection use booking not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      if (TERMINAL_STATES.has(existing.status)) {
        throw Object.assign(
          new Error(`Collection use booking ${existing.useNumber} is terminal (${existing.status}) and cannot be modified.`),
          { statusCode: 409, code: "TERMINAL_RECORD_IMMUTABLE" },
        );
      }

      const nextStatus = parsed.data.status ?? existing.status;
      if (!validateTransition(USE_TRANSITIONS, existing.status, nextStatus)) {
        throw Object.assign(
          new Error(`Cannot transition collection use booking from '${existing.status}' to '${nextStatus}'.`),
          { statusCode: 400, code: "INVALID_STATUS_TRANSITION" },
        );
      }

      let approvedBy = existing.approvedBy;
      let approvedByUserId = existing.approvedByUserId;

      if (nextStatus === "approved" && !existing.approvedBy) {
        const actorId = req.operator?.user.id ?? null;
        if (existing.requestedByUserId != null && actorId != null && existing.requestedByUserId === actorId) {
          throw Object.assign(
            new Error("A collection use booking cannot be approved by the same person who requested it."),
            { statusCode: 403, code: "SELF_APPROVAL_FORBIDDEN" },
          );
        }
        approvedBy = req.operator?.user.fullName ?? "Registrar";
        approvedByUserId = actorId;
      }

      if (nextStatus === "in_progress" && existing.status !== "in_progress" && existing.artworkId) {
        // R4-02: Verify actual physical custody of the locked artwork when Collection Use starts
        const [art] = await tx
          .select({ id: artworksTable.id, status: artworksTable.status, deletedAt: artworksTable.deletedAt })
          .from(artworksTable)
          .where(eq(artworksTable.id, existing.artworkId))
          .for("update")
          .limit(1);
        if (!art || art.deletedAt || art.status === "deaccessioned" || art.status === "returned_to_lender" || art.status === "on_loan_out") {
          throw Object.assign(
            new Error(`Cannot start collection use: artwork is currently out of custody (${art?.status ?? "missing"}).`),
            { statusCode: 409, code: "ACTUAL_CUSTODY_CONFLICT" },
          );
        }
        // R5-02: Only outward active/overdue loans remove physical custody; inward loans (loan_in) are held in institutional custody
        const activeDirectLoans = await tx
          .select({ loanNumber: loansTable.loanNumber, status: loansTable.status, loanType: loansTable.loanType })
          .from(loansTable)
          .where(eq(loansTable.artworkId, existing.artworkId));
        const activeLoanConflict = activeDirectLoans.find(
          (l) => l.loanType === "loan_out" && (l.status === "active" || l.status === "overdue"),
        );
        if (activeLoanConflict) {
          throw Object.assign(
            new Error(`Cannot start collection use: artwork is currently out on Loan Out ${activeLoanConflict.loanNumber}.`),
            { statusCode: 409, code: "ACTUAL_CUSTODY_CONFLICT" },
          );
        }
        const activeJoinedLoanIds = await tx
          .select({ loanId: loanObjectsTable.loanId })
          .from(loanObjectsTable)
          .where(eq(loanObjectsTable.artworkId, existing.artworkId));
        if (activeJoinedLoanIds.length > 0) {
          const joinedActive = await tx
            .select({ loanNumber: loansTable.loanNumber, status: loansTable.status, loanType: loansTable.loanType })
            .from(loansTable)
            .where(inArray(loansTable.id, activeJoinedLoanIds.map((r) => r.loanId)));
          const joinedConflict = joinedActive.find(
            (l) => l.loanType === "loan_out" && (l.status === "active" || l.status === "overdue"),
          );
          if (joinedConflict) {
            throw Object.assign(
              new Error(`Cannot start collection use: artwork is currently out on Loan Out ${joinedConflict.loanNumber}.`),
              { statusCode: 409, code: "ACTUAL_CUSTODY_CONFLICT" },
            );
          }
        }
        // Also prevent two simultaneous active collection uses on the same physical artwork
        const otherActiveUses = await tx
          .select({ id: collectionUsesTable.id, useNumber: collectionUsesTable.useNumber, status: collectionUsesTable.status })
          .from(collectionUsesTable)
          .where(eq(collectionUsesTable.artworkId, existing.artworkId));
        const activeUseConflict = otherActiveUses.find((u) => u.id !== id && u.status === "in_progress");
        if (activeUseConflict) {
          throw Object.assign(
            new Error(`Cannot start collection use: artwork is currently in active use under ${activeUseConflict.useNumber}.`),
            { statusCode: 409, code: "ACTUAL_CUSTODY_CONFLICT" },
          );
        }
      }

      const [row] = await tx
        .update(collectionUsesTable)
        .set({
          status: nextStatus,
          approvedBy,
          approvedByUserId,
          outputNotes: parsed.data.outputNotes !== undefined ? parsed.data.outputNotes : existing.outputNotes,
          restrictions: parsed.data.restrictions !== undefined ? parsed.data.restrictions : existing.restrictions,
          updatedAt: new Date(),
        })
        .where(eq(collectionUsesTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Use of Collections",
        action: "UPDATE_USE",
        entityType: "collection_use",
        entityId: id,
        summary: `Updated collection use ${existing.useNumber} (${existing.status} -> ${nextStatus}).`,
      });
      return row!;
    });

    res.json({ ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() });
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({ error: e.message, code: e.code });
      return;
    }
    next(err);
  }
});

// --- 2. Collections Review (F16, J2, J3) ---

const createReviewSchema = z.object({
  title: z.string().trim().min(1),
  scope: z.string().trim().min(1),
  criteriaMethodology: z.string().trim().min(1),
  assessorName: optTrimmed,
  reviewDate: isoDateField.optional(),
  artworkId: z.coerce.number().int().positive().optional().nullable(),
  significanceSummary: optTrimmed,
  recommendation: z.enum(["retain", "conserve", "research", "exhibit", "consider_disposal"]).default("retain"),
  actionOwner: optTrimmed,
  dueDate: isoDateField.optional().nullable(),
});

const patchReviewSchema = z.object({
  status: z.enum(["planned", "in_progress", "completed", "cancelled"]).optional(),
  significanceSummary: optTrimmed,
  recommendation: z.enum(["retain", "conserve", "research", "exhibit", "consider_disposal"]).optional(),
  actionOwner: optTrimmed,
  dueDate: isoDateField.optional().nullable(),
});

router.get("/collection-reviews", async (req, res, next) => {
  try {
    const rows = await listPage(req, res, collectionReviewsTable, collectionReviewsTable.createdAt);
    res.json(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() })));
  } catch (err) {
    next(err);
  }
});

router.post("/collection-reviews", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const parsed = createReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid collections review payload.", code: "VALIDATION_ERROR" });
      return;
    }
    const d = parsed.data;
    if (d.artworkId && !(await getArtworkStatus(d.artworkId))) {
      res.status(400).json({ error: `Artwork #${d.artworkId} does not exist.`, code: "ARTWORK_NOT_FOUND" });
      return;
    }

    const year = new Date().getFullYear();
    const seqRes = await db.execute<{ nextval: string }>(sql.raw(`SELECT nextval('seq_collection_review') AS nextval`));
    const reviewNumber = `REV-${year}-${Number((seqRes.rows[0] as { nextval?: string } | undefined)?.nextval ?? 1)}`;

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(collectionReviewsTable)
        .values({
          reviewNumber,
          title: d.title,
          scope: d.scope,
          criteriaMethodology: d.criteriaMethodology,
          assessorName: d.assessorName || req.operator?.user.fullName || "Curator",
          reviewDate: d.reviewDate || today(),
          artworkId: d.artworkId ?? null,
          significanceSummary: d.significanceSummary || null,
          recommendation: d.recommendation,
          actionOwner: d.actionOwner || null,
          dueDate: d.dueDate || null,
          status: "planned",
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Collections Review",
        action: "CREATE_REVIEW",
        entityType: "collection_review",
        entityId: row!.id,
        summary: `Created collections review ${reviewNumber}: ${d.title}.`,
      });
      return row!;
    });

    res.status(201).json({ ...created, createdAt: created.createdAt.toISOString(), updatedAt: created.updatedAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

router.patch("/collection-reviews/:id", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid review ID.", code: "VALIDATION_ERROR" });
      return;
    }
    const parsed = patchReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid review update.", code: "VALIDATION_ERROR" });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(collectionReviewsTable).where(eq(collectionReviewsTable.id, id)).for("update").limit(1);
      if (!existing) {
        throw Object.assign(new Error("Collections review not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      if (TERMINAL_STATES.has(existing.status)) {
        throw Object.assign(
          new Error(`Collections review ${existing.reviewNumber} is terminal (${existing.status}) and cannot be modified.`),
          { statusCode: 409, code: "TERMINAL_RECORD_IMMUTABLE" },
        );
      }
      const nextStatus = parsed.data.status ?? existing.status;
      if (!validateTransition(REVIEW_TRANSITIONS, existing.status, nextStatus)) {
        throw Object.assign(
          new Error(`Cannot transition collections review from '${existing.status}' to '${nextStatus}'.`),
          { statusCode: 400, code: "INVALID_STATUS_TRANSITION" },
        );
      }
      const nextSummary = parsed.data.significanceSummary !== undefined ? parsed.data.significanceSummary : existing.significanceSummary;
      const nextRec = parsed.data.recommendation ?? existing.recommendation;
      if (nextStatus === "completed" && !nextRec?.trim()) {
        throw Object.assign(
          new Error("A documented recommendation outcome is required before completing a collections review."),
          { statusCode: 400, code: "REVIEW_OUTCOME_REQUIRED" },
        );
      }

      const [row] = await tx
        .update(collectionReviewsTable)
        .set({
          status: nextStatus,
          significanceSummary: nextSummary,
          recommendation: nextRec,
          actionOwner: parsed.data.actionOwner !== undefined ? parsed.data.actionOwner : existing.actionOwner,
          dueDate: parsed.data.dueDate !== undefined ? parsed.data.dueDate : existing.dueDate,
          updatedAt: new Date(),
        })
        .where(eq(collectionReviewsTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Collections Review",
        action: "UPDATE_REVIEW",
        entityType: "collection_review",
        entityId: id,
        summary: `Updated collections review ${existing.reviewNumber} (${existing.status} -> ${nextStatus}, recommendation: ${row!.recommendation}).`,
      });
      return row!;
    });

    res.json({ ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

export default router;
