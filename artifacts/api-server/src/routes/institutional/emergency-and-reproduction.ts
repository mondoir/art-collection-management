import { nextRegisterNumber } from "../../lib/register-counter";
import { inputIssue } from "../../lib/input-issue";
import { Router, type IRouter } from "express";
import { listPage } from "../../lib/page-window";
import { eq, sql } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import { db, mediaAssetsTable, emergencyPlansTable, reproductionRecordsTable } from "@workspace/db";
import { requirePermission } from "../../lib/auth";
import { withArtworkLabels } from "../../lib/artwork-labels";
import { recordAuditEvent } from "../../lib/audit";
import { today } from "../../lib/calendar-date";
import { isoDateField, optTrimmed, EMERGENCY_TRANSITIONS, REPRODUCTION_TRANSITIONS, validateTransition, getArtworkStatus, locationExists } from "./shared";
import { staffOnly } from "../../lib/viewer-scope";

const router: IRouter = Router();

// --- 5. Emergency Plans (F18, J2, J3) ---

const createEmergencySchema = z.object({
  planCode: z.string().trim().min(1),
  title: z.string().trim().min(1),
  version: z.string().trim().min(1).optional(),
  locationId: z.coerce.number().int().positive().optional().nullable(),
  riskAssessmentSummary: z.string().trim().min(1),
  salvageInstructions: z.string().trim().min(1),
  emergencyContactsJson: optTrimmed,
  lastDrillDate: isoDateField.optional().nullable(),
  nextReviewDate: isoDateField.optional().nullable(),
  offsiteCopyLocation: optTrimmed,
  ownerName: optTrimmed,
});

const patchEmergencySchema = z.object({
  status: z.enum(["active", "under_review", "superseded", "archived"]).optional(),
  version: z.string().trim().min(1).optional(),
  riskAssessmentSummary: z.string().trim().min(1).optional(),
  salvageInstructions: z.string().trim().min(1).optional(),
  lastDrillDate: isoDateField.optional().nullable(),
  nextReviewDate: isoDateField.optional().nullable(),
  offsiteCopyLocation: optTrimmed,
  ownerName: optTrimmed,
});

router.get("/emergency-plans", staffOnly, async (req, res, next) => {
  try {
    const rows = await listPage(req, res, emergencyPlansTable, emergencyPlansTable.updatedAt);
    res.json(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() })));
  } catch (err) {
    next(err);
  }
});

router.post("/emergency-plans", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const parsed = createEmergencySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: inputIssue(parsed.error, "Invalid emergency plan payload."), code: "VALIDATION_ERROR" });
      return;
    }
    const d = parsed.data;
    if (d.locationId && !(await locationExists(d.locationId))) {
      res.status(400).json({ error: `Location #${d.locationId} does not exist.`, code: "LOCATION_NOT_FOUND" });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(emergencyPlansTable)
        .values({
          planCode: d.planCode,
          title: d.title,
          version: d.version || "1.0",
          locationId: d.locationId ?? null,
          riskAssessmentSummary: d.riskAssessmentSummary,
          salvageInstructions: d.salvageInstructions,
          emergencyContactsJson: d.emergencyContactsJson || null,
          lastDrillDate: d.lastDrillDate || null,
          nextReviewDate: d.nextReviewDate || null,
          offsiteCopyLocation: d.offsiteCopyLocation || null,
          ownerName: d.ownerName || req.operator?.user.fullName || "Registrar",
          status: "active",
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Emergency Planning",
        action: "CREATE_EMERGENCY_PLAN",
        entityType: "emergency_plan",
        entityId: row!.id,
        summary: `Registered emergency plan ${d.planCode} (${d.title}).`,
      });
      return row!;
    });

    res.status(201).json({ ...created, createdAt: created.createdAt.toISOString(), updatedAt: created.updatedAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

router.patch("/emergency-plans/:id", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid emergency plan ID.", code: "VALIDATION_ERROR" });
      return;
    }
    const parsed = patchEmergencySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: inputIssue(parsed.error, "Invalid emergency plan update."), code: "VALIDATION_ERROR" });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(emergencyPlansTable).where(eq(emergencyPlansTable.id, id)).for("update").limit(1);
      if (!existing) {
        throw Object.assign(new Error("Emergency plan not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      if (existing.status === "archived") {
        throw Object.assign(
          new Error(`Emergency plan ${existing.planCode} is archived and cannot be modified.`),
          { statusCode: 409, code: "TERMINAL_RECORD_IMMUTABLE" },
        );
      }
      const nextStatus = parsed.data.status ?? existing.status;
      if (!validateTransition(EMERGENCY_TRANSITIONS, existing.status, nextStatus)) {
        throw Object.assign(
          new Error(`Cannot transition emergency plan from '${existing.status}' to '${nextStatus}'.`),
          { statusCode: 400, code: "INVALID_STATUS_TRANSITION" },
        );
      }

      const [row] = await tx
        .update(emergencyPlansTable)
        .set({
          status: nextStatus,
          version: parsed.data.version ?? existing.version,
          riskAssessmentSummary: parsed.data.riskAssessmentSummary ?? existing.riskAssessmentSummary,
          salvageInstructions: parsed.data.salvageInstructions ?? existing.salvageInstructions,
          lastDrillDate: parsed.data.lastDrillDate !== undefined ? parsed.data.lastDrillDate : existing.lastDrillDate,
          nextReviewDate: parsed.data.nextReviewDate !== undefined ? parsed.data.nextReviewDate : existing.nextReviewDate,
          offsiteCopyLocation: parsed.data.offsiteCopyLocation !== undefined ? parsed.data.offsiteCopyLocation : existing.offsiteCopyLocation,
          ownerName: parsed.data.ownerName || existing.ownerName,
          updatedAt: new Date(),
        })
        .where(eq(emergencyPlansTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Emergency Planning",
        action: "UPDATE_EMERGENCY_PLAN",
        entityType: "emergency_plan",
        entityId: id,
        summary: `Updated emergency plan ${existing.planCode} (${existing.status} -> ${nextStatus}, lastDrill: ${row!.lastDrillDate ?? "none"}).`,
      });
      return row!;
    });

    res.json({ ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

// --- 6. Archival Reproduction Masters & Rights Provenance (F20, J2, J3) ---

const createReproductionSchema = z.object({
  artworkId: z.coerce.number().int().positive(),
  mediaAssetId: z.coerce.number().int().positive().optional().nullable(),
  masterFilename: z.string().trim().min(1),
  masterSha256: optTrimmed,
  creatorPhotographer: z.string().trim().min(1),
  creationDate: isoDateField.optional(),
  rightsOwner: z.string().trim().min(1),
  licenseTerms: optTrimmed,
  permittedUses: optTrimmed,
  expiryDate: isoDateField.optional().nullable(),
  creditLine: optTrimmed,
});

const patchReproductionSchema = z.object({
  status: z.enum(["master_archived", "licensed", "restricted", "expired", "archived"]).optional(),
  rightsOwner: z.string().trim().min(1).optional(),
  licenseTerms: optTrimmed,
  permittedUses: optTrimmed,
  expiryDate: isoDateField.optional().nullable(),
  creditLine: optTrimmed,
  masterSha256: optTrimmed,
});

router.get("/reproductions", async (req, res, next) => {
  try {
    const rows = await listPage(req, res, reproductionRecordsTable, reproductionRecordsTable.createdAt);
    res.json(await withArtworkLabels(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() }))));
  } catch (err) {
    next(err);
  }
});

router.post("/reproductions", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const parsed = createReproductionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: inputIssue(parsed.error, "Invalid reproduction payload."), code: "VALIDATION_ERROR" });
      return;
    }
    const d = parsed.data;
    if (!(await getArtworkStatus(d.artworkId))) {
      res.status(400).json({ error: `Artwork #${d.artworkId} does not exist.`, code: "ARTWORK_NOT_FOUND" });
      return;
    }
    if (d.mediaAssetId) {
      const [ma] = await db
        .select({ artworkId: mediaAssetsTable.artworkId })
        .from(mediaAssetsTable)
        .where(eq(mediaAssetsTable.id, d.mediaAssetId))
        .limit(1);
      if (!ma || ma.artworkId !== d.artworkId) {
        res.status(400).json({
          error: `Media asset #${d.mediaAssetId} does not belong to artwork #${d.artworkId}.`,
          code: "CROSS_OBJECT_REFERENCE_INVALID",
        });
        return;
      }
    }

    const year = new Date().getFullYear();

    const created = await db.transaction(async (tx) => {
      const reproductionNumber = `REP-${year}-${await nextRegisterNumber(tx, "seq_reproduction")}`;
      const [row] = await tx
        .insert(reproductionRecordsTable)
        .values({
          reproductionNumber,
          artworkId: d.artworkId,
          mediaAssetId: d.mediaAssetId ?? null,
          masterFilename: d.masterFilename,
          masterSha256: d.masterSha256 || null,
          creatorPhotographer: d.creatorPhotographer,
          creationDate: d.creationDate || today(),
          rightsOwner: d.rightsOwner,
          licenseTerms: d.licenseTerms || null,
          permittedUses: d.permittedUses || null,
          expiryDate: d.expiryDate || null,
          creditLine: d.creditLine || null,
          status: "master_archived",
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Reproduction",
        action: "REGISTER_REPRODUCTION",
        entityType: "reproduction",
        entityId: row!.id,
        summary: `Registered archival reproduction master ${reproductionNumber} (${d.masterFilename}) for artwork #${d.artworkId}.`,
      });
      return row!;
    });

    res.status(201).json({ ...created, createdAt: created.createdAt.toISOString(), updatedAt: created.updatedAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

router.patch("/reproductions/:id", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid reproduction ID.", code: "VALIDATION_ERROR" });
      return;
    }
    const parsed = patchReproductionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: inputIssue(parsed.error, "Invalid reproduction update."), code: "VALIDATION_ERROR" });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(reproductionRecordsTable).where(eq(reproductionRecordsTable.id, id)).for("update").limit(1);
      if (!existing) {
        throw Object.assign(new Error("Reproduction record not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      if (existing.status === "archived") {
        throw Object.assign(
          new Error(`Reproduction record ${existing.reproductionNumber} is archived and cannot be modified.`),
          { statusCode: 409, code: "TERMINAL_RECORD_IMMUTABLE" },
        );
      }
      const nextStatus = parsed.data.status ?? existing.status;
      if (!validateTransition(REPRODUCTION_TRANSITIONS, existing.status, nextStatus)) {
        throw Object.assign(
          new Error(`Cannot transition reproduction record from '${existing.status}' to '${nextStatus}'.`),
          { statusCode: 400, code: "INVALID_STATUS_TRANSITION" },
        );
      }

      const [row] = await tx
        .update(reproductionRecordsTable)
        .set({
          status: nextStatus,
          rightsOwner: parsed.data.rightsOwner ?? existing.rightsOwner,
          licenseTerms: parsed.data.licenseTerms !== undefined ? parsed.data.licenseTerms : existing.licenseTerms,
          permittedUses: parsed.data.permittedUses !== undefined ? parsed.data.permittedUses : existing.permittedUses,
          expiryDate: parsed.data.expiryDate !== undefined ? parsed.data.expiryDate : existing.expiryDate,
          creditLine: parsed.data.creditLine !== undefined ? parsed.data.creditLine : existing.creditLine,
          masterSha256: parsed.data.masterSha256 !== undefined ? parsed.data.masterSha256 : existing.masterSha256,
          updatedAt: new Date(),
        })
        .where(eq(reproductionRecordsTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Reproduction",
        action: "UPDATE_REPRODUCTION",
        entityType: "reproduction",
        entityId: id,
        summary: `Updated reproduction ${existing.reproductionNumber} (${existing.status} -> ${nextStatus}, expiry: ${row!.expiryDate ?? "none"}).`,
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

export default router;
