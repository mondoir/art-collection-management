import { inputIssue } from "../lib/input-issue";
// A governed correction of an insurance record. Ordinary changes and renewals
// stay on PATCH; this also reaches ended periods and ended policies.
import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, insurancePoliciesTable } from "@workspace/db";
import { recordAuditEvent } from "../lib/audit";
import { requirePermission } from "../lib/auth";
import { requireLink } from "../lib/document-policy";
import { amendmentSchema, amendPolicy } from "../lib/policy-amendment";
import { policyBody } from "../lib/policy-terms";
import { requireRevision } from "../lib/revision";

const router: IRouter = Router();

router.post("/insurance-policies/:id/amendments", requirePermission("canViewValuations"), async (req, res, next) => {
  try {
    const role = req.operator?.user.role;
    if (role !== "super_admin" && role !== "registrar") {
      res.status(403).json({ error: "Only a Registrar or Super Admin can update insurance and indemnity policies.", code: "POLICY_ROLE_REQUIRED" });
      return;
    }
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
      res.status(400).json({ error: "Invalid insurance policy ID.", code: "VALIDATION_ERROR" });
      return;
    }
    const parsed = amendmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: inputIssue(parsed.error, "Invalid policy update."), code: "VALIDATION_ERROR" });
      return;
    }
    await requireLink(req, parsed.data.changes.documentUrl, "insurance");
    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(insurancePoliciesTable).where(eq(insurancePoliciesTable.id, id)).for("update").limit(1);
      if (!existing) throw Object.assign(new Error("Insurance policy not found."), { statusCode: 404, code: "NOT_FOUND" });
      requireRevision(parsed.data, existing.revision);
      const { values, summary } = amendPolicy(existing, parsed.data, req.operator!.user.fullName);
      const [row] = await tx.update(insurancePoliciesTable).set({ ...values, updatedAt: new Date() }).where(eq(insurancePoliciesTable.id, id)).returning();
      await recordAuditEvent({ req, tx, procedure: "Insurance & Indemnity", action: "CORRECT_POLICY", entityType: "insurance_policy", entityId: id, summary });
      return row!;
    });
    res.json(policyBody(updated));
  } catch (err) {
    next(err);
  }
});

export default router;
