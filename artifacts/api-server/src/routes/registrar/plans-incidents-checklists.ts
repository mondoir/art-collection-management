import { nextRegisterNumber } from "../../lib/register-counter";
import { Router, type IRouter } from "express";
import { listPage } from "../../lib/page-window";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, checklistProgressTable, documentationPlansTable, incidentsTable } from "@workspace/db";
import { reject } from "../../lib/receipt-policy";
import { requirePermission } from "../../lib/auth";
import { recordAuditEvent } from "../../lib/audit";
import { today } from "../../lib/calendar-date";
import { staffOnly } from "../../lib/viewer-scope";

const router: IRouter = Router();

// --- 3. Documentation Planning Register (F9) ---

router.get("/documentation-plans", async (req, res, next) => {
  try {
    const rows = await listPage(req, res, documentationPlansTable, documentationPlansTable.createdAt);
    res.json(
      rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/documentation-plans", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const title = typeof b["title"] === "string" ? b["title"].trim() : "";
    const objective = typeof b["objective"] === "string" ? b["objective"].trim() : "";
    const targetProcedure = typeof b["targetProcedure"] === "string" ? b["targetProcedure"].trim() : "Cataloguing";
    if (!title || !objective) {
      res.status(400).json({ error: "title and objective are required." });
      return;
    }
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(documentationPlansTable)
        .values({
          title,
          objective,
          targetProcedure,
          targetDate: typeof b["targetDate"] === "string" ? b["targetDate"].trim() || null : null,
          ownerName: typeof b["ownerName"] === "string" && b["ownerName"].trim() ? b["ownerName"].trim() : (req.operator?.user.fullName ?? "Registrar"),
          status: "planned",
          progressPercent: 0,
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Documentation Planning",
        action: "CREATE_PLAN",
        entityType: "documentation_plan",
        entityId: row!.id,
        summary: `Created documentation plan objective: ${title}.`,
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

router.patch("/documentation-plans/:id", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    const [existing] = await db.select().from(documentationPlansTable).where(eq(documentationPlansTable.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Documentation plan not found." });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (b["status"] !== undefined && !["planned", "in_progress", "completed"].includes(String(b["status"]))) reject("Unknown plan status.", 400);
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(documentationPlansTable)
        .set({
          status: typeof b["status"] === "string" ? b["status"].trim() : existing.status,
          progressPercent: typeof b["progressPercent"] === "number" ? Math.min(100, Math.max(0, b["progressPercent"])) : existing.progressPercent,
          lastReviewDate: typeof b["lastReviewDate"] === "string" ? b["lastReviewDate"].trim() : today(),
          reviewNotes: typeof b["reviewNotes"] === "string" ? b["reviewNotes"].trim() : existing.reviewNotes,
          updatedAt: new Date(),
        })
        .where(eq(documentationPlansTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Documentation Planning",
        action: "UPDATE_PLAN",
        entityType: "documentation_plan",
        entityId: id,
        summary: `Updated documentation plan '${existing.title}' (${row!.status}, ${row!.progressPercent}%).`,
      });
      return row!;
    });

    res.json({
      ...updated,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// --- 4. Damage & Loss Incident Register ---

router.get("/incidents", staffOnly, async (req, res, next) => {
  try {
    const rows = await listPage(req, res, incidentsTable, incidentsTable.createdAt);
    res.json(
      rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/incidents", requirePermission("canLogCondition"), async (req, res, next) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const incidentType = typeof b["incidentType"] === "string" ? b["incidentType"].trim() : "";
    const circumstances = typeof b["circumstances"] === "string" ? b["circumstances"].trim() : "";
    if (!incidentType || !circumstances) {
      res.status(400).json({ error: "incidentType and circumstances are required." });
      return;
    }

    const year = new Date().getFullYear();

    const created = await db.transaction(async (tx) => {
      if (typeof b["artworkId"] === "number" && !(await tx.execute(sql`SELECT 1 FROM artworks WHERE id = ${b["artworkId"]}`)).rows.length) {
        throw Object.assign(new Error("Artwork record not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      const incidentNumber = `INC-${year}-${await nextRegisterNumber(tx, "seq_incident")}`;
      const [row] = await tx
        .insert(incidentsTable)
        .values({
          incidentNumber,
          artworkId: typeof b["artworkId"] === "number" ? b["artworkId"] : null,
          incidentType,
          discoveredDate: typeof b["discoveredDate"] === "string" && b["discoveredDate"].trim() ? b["discoveredDate"].trim() : today(),
          discoveredBy: req.operator?.user.fullName ?? "Registrar",
          circumstances,
          immediateAction: typeof b["immediateAction"] === "string" ? b["immediateAction"].trim() : null,
          ownerNotifiedAt: typeof b["ownerNotifiedAt"] === "string" ? b["ownerNotifiedAt"].trim() : null,
          policeRef: typeof b["policeRef"] === "string" ? b["policeRef"].trim() : null,
          insuranceClaimRef: typeof b["insuranceClaimRef"] === "string" ? b["insuranceClaimRef"].trim() : null,
          status: "open",
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Damage & Loss",
        action: "LOG_INCIDENT",
        entityType: "incident",
        entityId: row!.id,
        summary: `Logged ${incidentType} incident ${incidentNumber}.`,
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

// An incident moves forward, and each step adds to its history without replacing it.
const INCIDENT_TRANSITIONS: Record<string, string[]> = { open: ["investigating", "resolved"], investigating: ["resolved"], resolved: [] };

router.patch("/incidents/:id", requirePermission("canLogCondition"), async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) reject("Invalid incident ID.", 400);
    const b = (req.body ?? {}) as Record<string, unknown>;
    const text = (key: string) => (typeof b[key] === "string" ? (b[key] as string).trim() : "");
    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(incidentsTable).where(eq(incidentsTable.id, id)).for("update").limit(1);
      if (!existing) reject("Incident not found.", 404);
      if (existing!.status === "resolved") reject("A resolved incident cannot be changed. Log a new incident if something further happened.", 409);
      const status = text("status") || existing!.status;
      const note = text("note");
      if (status !== existing!.status) {
        if (!(INCIDENT_TRANSITIONS[existing!.status] ?? []).includes(status)) reject(`Cannot move an incident from '${existing!.status}' to '${status}'.`, 400);
        if (!note) reject("Describe what was found or done.", 400);
      }
      const entry = note ? `[${today()} ${req.operator?.user.fullName ?? "Staff"}, ${status}] ${note}` : "";
      const [row] = await tx
        .update(incidentsTable)
        .set({
          status,
          immediateAction: entry ? [existing!.immediateAction, entry].filter(Boolean).join("\n") : existing!.immediateAction,
          ownerNotifiedAt: text("ownerNotifiedAt") || existing!.ownerNotifiedAt,
          policeRef: text("policeRef") || existing!.policeRef,
          insuranceClaimRef: text("insuranceClaimRef") || existing!.insuranceClaimRef,
          updatedAt: new Date(),
        })
        .where(eq(incidentsTable.id, id))
        .returning();
      await recordAuditEvent({
        req,
        tx,
        procedure: "Damage & Loss",
        action: "UPDATE_INCIDENT",
        entityType: "incident",
        entityId: id,
        summary: `Updated incident ${existing!.incidentNumber} (${existing!.status} -> ${status}).`,
      });
      return row!;
    });
    res.json({ ...updated, createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

// --- 5. Persistent Intake / Backlog Checklist Progress (F9) ---

router.get("/checklists/progress", async (req, res, next) => {
  try {
    const workflowKey = typeof req.query["workflowKey"] === "string" ? req.query["workflowKey"] : undefined;
    const rows = await listPage(
      req,
      res,
      checklistProgressTable,
      checklistProgressTable.completedAt,
      workflowKey ? eq(checklistProgressTable.workflowKey, workflowKey) : undefined,
    );
    res.json(rows.map((r) => ({ ...r, completedAt: r.completedAt.toISOString() })));
  } catch (err) {
    next(err);
  }
});

router.post("/checklists/progress", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workflowKey = typeof b["workflowKey"] === "string" ? b["workflowKey"].trim() : "";
    const stepKey = typeof b["stepKey"] === "string" ? b["stepKey"].trim() : "";
    const completed = b["completed"] !== false;
    const artworkId = typeof b["artworkId"] === "number" ? b["artworkId"] : null;
    if (!workflowKey || !stepKey) {
      res.status(400).json({ error: "workflowKey and stepKey are required." });
      return;
    }

    // F15: Scope checklist deletion strictly by artworkId so unchecking object A never clears object B
    const scopePredicate =
      artworkId != null
        ? and(
            eq(checklistProgressTable.workflowKey, workflowKey),
            eq(checklistProgressTable.stepKey, stepKey),
            eq(checklistProgressTable.artworkId, artworkId),
          )
        : and(
            eq(checklistProgressTable.workflowKey, workflowKey),
            eq(checklistProgressTable.stepKey, stepKey),
            isNull(checklistProgressTable.artworkId),
          );

    if (!completed) {
      await db.transaction(async (tx) => {
        await tx.delete(checklistProgressTable).where(scopePredicate);
        await recordAuditEvent({
          req,
          tx,
          procedure: "Documentation Planning",
          action: "CHECKLIST_UNCHECK",
          entityType: "checklist",
          entityId: artworkId,
          summary: `Unchecked checklist step ${workflowKey}/${stepKey}${artworkId ? ` for artwork #${artworkId}` : ""}.`,
        });
      });
      res.json({ workflowKey, stepKey, artworkId, completed: false });
      return;
    }

    const existingRow = await db.select().from(checklistProgressTable).where(scopePredicate).limit(1);
    if (existingRow[0]) {
      res.status(200).json({ ...existingRow[0], completedAt: existingRow[0].completedAt.toISOString() });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(checklistProgressTable)
        .values({
          workflowKey,
          artworkId,
          stepKey,
          completedBy: req.operator?.user.fullName ?? "Registrar",
        })
        .returning();
      await recordAuditEvent({
        req,
        tx,
        procedure: "Documentation Planning",
        action: "CHECKLIST_CHECK",
        entityType: "checklist",
        entityId: artworkId ?? row!.id,
        summary: `Checked checklist step ${workflowKey}/${stepKey}${artworkId ? ` for artwork #${artworkId}` : ""}.`,
      });
      return row!;
    });

    res.status(201).json({ ...created, completedAt: created.completedAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

export default router;
