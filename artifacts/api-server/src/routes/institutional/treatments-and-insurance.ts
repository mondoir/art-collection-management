import { Router, type IRouter } from "express";
import { listPage } from "../../lib/page-window";
import { requireLink, confidential } from "../../lib/document-policy";
import { organisationCurrency } from "../../lib/organisation-currency";
import { eq, sql } from "drizzle-orm";
import { requireRevision } from "../../lib/revision";
import { z } from "@workspace/api-zod";
import { db, conditionReportsTable, conservationTreatmentsTable, insurancePoliciesTable } from "@workspace/db";
import { requirePermission } from "../../lib/auth";
import { withArtworkLabels } from "../../lib/artwork-labels";
import { recordAuditEvent } from "../../lib/audit";
import { isValidIsoCurrency, normalizeDecimalMoney, requireCurrencyScale } from "../../lib/money";
import { nextTerms, policyBody } from "../../lib/policy-terms";
import { isoDateField, optTrimmed, finiteNumberOpt, TREATMENT_TRANSITIONS, POLICY_TRANSITIONS, validateTransition, getArtworkStatus, TERMINAL_STATES } from "./shared";

const router: IRouter = Router();

// --- 3. Conservation Treatments (F17, J1, J3) ---

const createTreatmentSchema = z.object({
  artworkId: z.coerce.number().int().positive(),
  conditionReportId: z.coerce.number().int().positive().optional().nullable(),
  practitionerName: z.string().trim().min(1),
  methodAndMaterials: z.string().trim().min(1),
  riskNotes: optTrimmed,
  costAmount: finiteNumberOpt,
  currency: z
    .string()
    .trim()
    .refine((s) => isValidIsoCurrency(s), { message: "Currency must be a valid 3-letter ISO 4217 code" })
    .transform((s) => s.toUpperCase())
    .optional(),
  nextReviewDate: isoDateField.optional().nullable(),
});

const patchTreatmentSchema = z.object({
  status: z.enum(["proposed", "authorized", "in_progress", "completed", "cancelled"]).optional(),
  startDate: isoDateField.optional().nullable(),
  completionDate: isoDateField.optional().nullable(),
  outcomeNotes: optTrimmed,
  nextReviewDate: isoDateField.optional().nullable(),
  costAmount: finiteNumberOpt,
});

router.get("/conservation-treatments", async (req, res, next) => {
  try {
    const canViewValuations = Boolean(req.operator?.permissions.canViewValuations);
    const rows = await listPage(req, res, conservationTreatmentsTable, conservationTreatmentsTable.createdAt);
    res.json(await withArtworkLabels(
      rows.map((r) => ({
        ...r,
        currency:canViewValuations?r.currency:null,costAmount: canViewValuations ? r.costAmount : null,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    ));
  } catch (err) {
    next(err);
  }
});

router.post("/conservation-treatments", requirePermission("canLogCondition"), async (req, res, next) => {
  try {
    if(!confidential(req)&&req.body?.costAmount!=null){res.status(403).json({error:"Restricted costs."});return}
    const parsed = createTreatmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid conservation treatment payload.", code: "VALIDATION_ERROR" });
      return;
    }
    const d = parsed.data;
    if (!(await getArtworkStatus(d.artworkId))) {
      res.status(400).json({ error: `Artwork #${d.artworkId} does not exist.`, code: "ARTWORK_NOT_FOUND" });
      return;
    }
    if (d.conditionReportId) {
      const [cr] = await db
        .select({ artworkId: conditionReportsTable.artworkId })
        .from(conditionReportsTable)
        .where(eq(conditionReportsTable.id, d.conditionReportId))
        .limit(1);
      if (!cr || cr.artworkId !== d.artworkId) {
        res.status(400).json({
          error: `Condition report #${d.conditionReportId} does not belong to artwork #${d.artworkId}.`,
          code: "CROSS_OBJECT_REFERENCE_INVALID",
        });
        return;
      }
    }

    const year = new Date().getFullYear();
    const seqRes = await db.execute<{ nextval: string }>(sql.raw(`SELECT nextval('seq_conservation_treatment') AS nextval`));
    const treatmentNumber = `CON-${year}-${Number((seqRes.rows[0] as { nextval?: string } | undefined)?.nextval ?? 1)}`;

    const created = await db.transaction(async (tx) => {
      const defaultCurrency=await organisationCurrency(tx,d.currency);
      if (d.costAmount != null) requireCurrencyScale(normalizeDecimalMoney(d.costAmount), defaultCurrency);
      const [row] = await tx
        .insert(conservationTreatmentsTable)
        .values({
          treatmentNumber,
          artworkId: d.artworkId,
          conditionReportId: d.conditionReportId ?? null,
          proposedBy: req.operator?.user.fullName ?? "Conservator",
          proposedByUserId: req.operator?.user.id ?? null,
          practitionerName: d.practitionerName,
          methodAndMaterials: d.methodAndMaterials,
          riskNotes: d.riskNotes || null,
          costAmount: d.costAmount != null ? String(d.costAmount) : null,
          currency: defaultCurrency,
          nextReviewDate: d.nextReviewDate || null,
          status: "proposed",
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Collections Care & Conservation",
        action: "PROPOSE_TREATMENT",
        entityType: "conservation_treatment",
        entityId: row!.id,
        summary: `Proposed conservation treatment ${treatmentNumber} for artwork #${d.artworkId} (${d.practitionerName}).`,
      });
      return row!;
    });

    res.status(201).json({ ...created,...(!confidential(req)?{costAmount:null,currency:null}:{}), createdAt: created.createdAt.toISOString(), updatedAt: created.updatedAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

router.patch("/conservation-treatments/:id", requirePermission("canLogCondition"), async (req, res, next) => {
  try {
    if(!confidential(req)&&req.body?.costAmount!=null){res.status(403).json({error:"Restricted costs."});return}
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid conservation treatment ID.", code: "VALIDATION_ERROR" });
      return;
    }
    const parsed = patchTreatmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid treatment update.", code: "INVALID_STATUS_TRANSITION" });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(conservationTreatmentsTable).where(eq(conservationTreatmentsTable.id, id)).for("update").limit(1);
      if (!existing) {
        throw Object.assign(new Error("Conservation treatment record not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      if (TERMINAL_STATES.has(existing.status)) {
        throw Object.assign(
          new Error(`Conservation treatment ${existing.treatmentNumber} is terminal (${existing.status}) and cannot be modified.`),
          { statusCode: 409, code: "TERMINAL_RECORD_IMMUTABLE" },
        );
      }

      const nextStatus = parsed.data.status ?? existing.status;
      if (!validateTransition(TREATMENT_TRANSITIONS, existing.status, nextStatus)) {
        throw Object.assign(
          new Error(`Cannot transition conservation treatment from '${existing.status}' to '${nextStatus}'.`),
          { statusCode: 400, code: "INVALID_STATUS_TRANSITION" },
        );
      }

      let authorizedBy = existing.authorizedBy;
      let authorizedByUserId = existing.authorizedByUserId;

      if (nextStatus === "authorized" && !existing.authorizedBy) {
        const actorId = req.operator?.user.id ?? null;
        if (existing.proposedByUserId != null && actorId != null && existing.proposedByUserId === actorId) {
          throw Object.assign(
            new Error("A conservation treatment proposal must be authorized by a different staff member."),
            { statusCode: 403, code: "SELF_APPROVAL_FORBIDDEN" },
          );
        }
        authorizedBy = req.operator?.user.fullName ?? "Registrar";
        authorizedByUserId = actorId;
      }

      const finalStartDate = parsed.data.startDate !== undefined ? parsed.data.startDate : existing.startDate;
      const finalCompletionDate = parsed.data.completionDate !== undefined ? parsed.data.completionDate : existing.completionDate;
      const finalOutcomeNotes = parsed.data.outcomeNotes !== undefined ? parsed.data.outcomeNotes : existing.outcomeNotes;
      if (finalStartDate && finalCompletionDate && finalCompletionDate < finalStartDate) {
        throw Object.assign(
          new Error("Conservation treatment completionDate must be on or after startDate."),
          { statusCode: 400, code: "INVALID_DATE_RANGE" },
        );
      }
      if (nextStatus === "completed" && (!finalCompletionDate || !finalOutcomeNotes)) {
        throw Object.assign(
          new Error("Completing a conservation treatment requires both completionDate and outcomeNotes."),
          { statusCode: 400, code: "COMPLETION_DETAILS_REQUIRED" },
        );
      }

      // An earlier value that is left alone stays as it was recorded.
      const newCost = confidential(req) && parsed.data.costAmount != null ? normalizeDecimalMoney(parsed.data.costAmount) : null;
      if (newCost && existing.currency && newCost !== (existing.costAmount && normalizeDecimalMoney(existing.costAmount))) requireCurrencyScale(newCost, existing.currency);

      const [row] = await tx
        .update(conservationTreatmentsTable)
        .set({
          status: nextStatus,
          authorizedBy,
          authorizedByUserId,
          startDate: finalStartDate,
          completionDate: finalCompletionDate,
          outcomeNotes: finalOutcomeNotes,
          nextReviewDate: parsed.data.nextReviewDate !== undefined ? parsed.data.nextReviewDate : existing.nextReviewDate,
          costAmount: confidential(req)&&parsed.data.costAmount !== undefined ? (parsed.data.costAmount != null ? String(parsed.data.costAmount) : null) : existing.costAmount,
          updatedAt: new Date(),
        })
        .where(eq(conservationTreatmentsTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Collections Care & Conservation",
        action: "UPDATE_TREATMENT",
        entityType: "conservation_treatment",
        entityId: id,
        summary: `Updated conservation treatment ${existing.treatmentNumber} (${existing.status} -> ${nextStatus}).`,
      });
      return row!;
    });

    res.json({ ...updated,...(!confidential(req)?{costAmount:null,currency:null}:{}), createdAt: updated.createdAt.toISOString(), updatedAt: updated.updatedAt.toISOString() });
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({ error: e.message, code: e.code });
      return;
    }
    next(err);
  }
});

// --- 4. Insurance & Indemnity Policies (F18, J2, J3, J5) ---

const requiredDecimalPositive = z
  .union([z.number(), z.string().trim().min(1)])
  .transform((v, ctx) => {
    try {
      // MCM-073-03: Preserve up to 4 fractional digits on required policy coverage amounts
      const normalized = normalizeDecimalMoney(v, { maxFractionDigits: 4 });
      if (normalized === "0.00") {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Must be greater than zero" });
        return z.NEVER;
      }
      return normalized;
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : "Must be a valid positive decimal amount",
      });
      return z.NEVER;
    }
  });

const createPolicySchema = z.object({
  policyNumber: z.string().trim().min(1),
  insurerName: z.string().trim().min(1),
  insuredParty: z.string().trim().min(1),
  coverageType: z.enum(["all_risks", "government_indemnity", "transit", "named_perils"]).default("all_risks"),
  coverageAmount: requiredDecimalPositive,
  currency: z
    .string()
    .trim()
    .refine((s) => isValidIsoCurrency(s), { message: "Currency must be a valid 3-letter ISO 4217 code" })
    .transform((s) => s.toUpperCase())
    .optional(),
  deductibleAmount: finiteNumberOpt,
  startDate: isoDateField,
  endDate: isoDateField,
  territory: optTrimmed,
  exclusions: optTrimmed,
  documentUrl: optTrimmed,
});

const patchPolicySchema = z.object({
  status: z.enum(["active", "renewed", "expired", "cancelled"]).optional(),
  startDate: isoDateField.optional(),
  endDate: isoDateField.optional(),
  coverageType: createPolicySchema.shape.coverageType.removeDefault().optional(),
  coverageAmount: requiredDecimalPositive.optional(),
  currency: createPolicySchema.shape.currency,
  // An empty answer clears the deductible.
  deductibleAmount: z.literal("").or(finiteNumberOpt),
  territory: optTrimmed,
  exclusions: optTrimmed,
  documentUrl: optTrimmed,
  reason: optTrimmed,
  // The same figures apply in the new currency.
  confirmSameAmounts: z.enum(["yes", ""]).or(z.boolean()).optional(),
});

router.get("/insurance-policies", requirePermission("canViewValuations"), async (req, res, next) => {
  try {
    const rows = await listPage(req, res, insurancePoliciesTable, insurancePoliciesTable.endDate);
    res.json(rows.map(policyBody));
  } catch (err) {
    next(err);
  }
});

router.post("/insurance-policies", requirePermission("canViewValuations"), async (req, res, next) => {
  try {
    await requireLink(req,req.body?.documentUrl,"insurance");
    // J5: Creating/modifying insurance policies is restricted to Registrar and Super Admin
    const role = req.operator?.user.role;
    if (role !== "super_admin" && role !== "registrar") {
      res.status(403).json({
        error: "Only a Registrar or Super Admin can register insurance and indemnity policies.",
        code: "POLICY_ROLE_REQUIRED",
      });
      return;
    }
    const parsed = createPolicySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid insurance policy payload.", code: "VALIDATION_ERROR" });
      return;
    }
    const d = parsed.data;
    if (d.endDate < d.startDate) {
      res.status(400).json({ error: "endDate must be on or after startDate.", code: "INVALID_DATE_RANGE" });
      return;
    }

    const created = await db.transaction(async (tx) => {
      // R14-02: Share transactional lock with org_settings so insurance policy creation serializes with PATCH /settings currency lock
      const defaultCurrency=await organisationCurrency(tx,d.currency);
      requireCurrencyScale(d.coverageAmount, defaultCurrency);
      if (d.deductibleAmount != null) requireCurrencyScale(normalizeDecimalMoney(d.deductibleAmount), defaultCurrency);
      const [row] = await tx
        .insert(insurancePoliciesTable)
        .values({
          policyNumber: d.policyNumber,
          insurerName: d.insurerName,
          insuredParty: d.insuredParty,
          coverageType: d.coverageType,
          coverageAmount: String(d.coverageAmount),
          currency: defaultCurrency,
          deductibleAmount: d.deductibleAmount != null ? String(d.deductibleAmount) : null,
          startDate: d.startDate,
          endDate: d.endDate,
          territory: d.territory || null,
          exclusions: d.exclusions || null,
          documentUrl: d.documentUrl || null,
          status: "active",
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Insurance & Indemnity",
        action: "CREATE_POLICY",
        entityType: "insurance_policy",
        entityId: row!.id,
        summary: `Registered insurance policy ${d.policyNumber} (${d.insurerName}, ${d.startDate} to ${d.endDate}).`,
      });
      return row!;
    });

    res.status(201).json(policyBody(created));
  } catch (err) {
    next(err);
  }
});

router.patch("/insurance-policies/:id", requirePermission("canViewValuations"), async (req, res, next) => {
  try {
    await requireLink(req,req.body?.documentUrl,"insurance");
    const role = req.operator?.user.role;
    if (role !== "super_admin" && role !== "registrar") {
      res.status(403).json({
        error: "Only a Registrar or Super Admin can update insurance and indemnity policies.",
        code: "POLICY_ROLE_REQUIRED",
      });
      return;
    }
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid insurance policy ID.", code: "VALIDATION_ERROR" });
      return;
    }
    const parsed = patchPolicySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid policy update.", code: "VALIDATION_ERROR" });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(insurancePoliciesTable).where(eq(insurancePoliciesTable.id, id)).for("update").limit(1);
      if (!existing) {
        throw Object.assign(new Error("Insurance policy not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      requireRevision(req.body, existing.revision);
      if (TERMINAL_STATES.has(existing.status)) {
        throw Object.assign(
          new Error(`Insurance policy ${existing.policyNumber} is terminal (${existing.status}) and cannot be modified.`),
          { statusCode: 409, code: "TERMINAL_RECORD_IMMUTABLE" },
        );
      }
      const { nextStatus, kind, values } = nextTerms(existing, parsed.data, req.operator!.user.fullName);
      if (!validateTransition(POLICY_TRANSITIONS, existing.status, nextStatus)) {
        throw Object.assign(
          new Error(`Cannot transition insurance policy from '${existing.status}' to '${nextStatus}'.`),
          { statusCode: 400, code: "INVALID_STATUS_TRANSITION" },
        );
      }

      const [row] = await tx
        .update(insurancePoliciesTable)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(insurancePoliciesTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Insurance & Indemnity",
        action: kind === "renewal" ? "RENEW_POLICY" : kind === "correction" ? "CORRECT_POLICY" : "UPDATE_POLICY",
        entityType: "insurance_policy",
        entityId: id,
        summary: `Updated insurance policy ${existing.policyNumber} (${existing.status} -> ${nextStatus}, ${row!.startDate} to ${row!.endDate})${kind === "correction" ? `, corrected: ${parsed.data.reason}` : ""}.`,
      });
      return row!;
    });

    res.json(policyBody(updated));
  } catch (err) {
    next(err);
  }
});

export default router;
