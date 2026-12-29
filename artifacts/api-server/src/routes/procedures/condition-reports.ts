import { Router, type IRouter } from "express";
import { asOf } from "../../lib/effective-records";
import { requireLink } from "../../lib/document-policy";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, artworksTable, conditionReportsTable } from "@workspace/db";
import { CreateConditionReportBody } from "@workspace/api-zod";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { getArtworkLookupMap } from "./shared";

const router: IRouter = Router();

// --- Condition Checking & Conservation ---
router.post("/condition-reports", requirePermission("canLogCondition"), async (req, res, next) => {
  try {
    const parsed = CreateConditionReportBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid condition report payload." });
      return;
    }

    // F17 + F10: Insert condition report + derive latest grade by inspectionDate + write audit atomically
    const data = parsed.data;
    await requireLink(req,data.documentUrl,"condition",data.artworkId);
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(conditionReportsTable)
        .values({
          artworkId: data.artworkId,
          inspectionDate: data.inspectionDate,
          inspectorName: data.inspectorName.trim(),
          conditionGrade: data.conditionGrade,
          summary: data.summary.trim(),
          structuralNotes: data.structuralNotes ?? null,
          surfaceNotes: data.surfaceNotes ?? null,
          environmentalNotes: data.environmentalNotes ?? null,
          treatmentRecommended: data.treatmentRecommended ?? false,
          treatmentStatus: data.treatmentStatus ?? "none",
          nextCheckDue: data.nextCheckDue ?? null,
          priority: data.priority ?? "routine",
          documentUrl: data.documentUrl ?? null,
          documentFilename: data.documentFilename ?? null,
        })
        .returning();

      // Only update artwork.conditionGrade to the latest inspection by effective inspectionDate
      const [latest] = await tx
        .select({ conditionGrade: conditionReportsTable.conditionGrade })
        .from(conditionReportsTable)
        .where(and(eq(conditionReportsTable.artworkId, data.artworkId),sql`${conditionReportsTable.inspectionDate} <= ${asOf}`))
        .orderBy(desc(conditionReportsTable.inspectionDate), desc(conditionReportsTable.id))
        .limit(1);

      if (latest) {
        await tx
          .update(artworksTable)
          .set({ conditionGrade: latest.conditionGrade, updatedAt: new Date() })
          .where(eq(artworksTable.id, data.artworkId));
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: "Condition Checking",
        action: "INSPECT",
        entityType: "condition_report",
        entityId: row!.id,
        summary: `Logged ${data.conditionGrade} condition report (${data.inspectionDate}) for artwork #${data.artworkId}.`,
        actorName: data.inspectorName.trim(),
        details: { conditionGrade: data.conditionGrade, inspectionDate: data.inspectionDate, priority: data.priority ?? "routine" },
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
