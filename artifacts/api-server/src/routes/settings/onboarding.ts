import { inputIssue } from "../../lib/input-issue";
import { Router, type IRouter } from "express";
import { lockManager } from "../../lib/admin-continuity";
import { requireCurrency } from "../../lib/organisation-currency";
import { eq } from "drizzle-orm";
import { db, orgSettingsTable, locationsTable, orgUsersTable, insurancePoliciesTable, emergencyPlansTable } from "@workspace/db";
import { z } from "@workspace/api-zod";
import { regionalFields } from "../../lib/regional-input";
import { isCalendarDate } from "../../lib/calendar-date";
import { hashPassword, requirePermission } from "../../lib/auth";
import { normalizeDecimalMoney, decimalToScaledBigInt, requireCurrencyScale } from "../../lib/money";
import { recordAuditEvent } from "../../lib/audit";
import { validateSupportedCurrencyCode } from "../../lib/migration-mapper";
import { ensureSettingsRow, hasFinancialRecords } from "../settings";

const router: IRouter = Router();

const onboardingSchema = z.object({
  organizationName: z.string().trim().min(2, "Institution name is required"),
  institutionType: z.enum(["museum", "foundation", "gallery", "private_collection", "university_archive", "corporate"]).default("museum"),
  regionCountry: regionalFields.regionCountry.default(""),
  currencyCode: z.string().trim().min(3).max(6).optional(),
  currencySymbol: z.string().trim().min(1).max(8).optional(),
  timezone: regionalFields.timezone.default("UTC"),
  locale: regionalFields.locale.default("en"),
  taxLabel: regionalFields.taxLabel.default("Tax"),
  taxRatePct: regionalFields.taxRatePct.default(0),
  publicPortalTitle: z.string().trim().min(1).optional(),
  publicBaseUrl: z.string().trim().optional().nullable(),
  locations: z
    .array(
      z.object({
        name: z.string().trim().min(1),
        code: z.string().trim().min(1).max(24),
        locationType: z.enum(["storage_vault", "gallery", "conservation_lab", "transit", "external_loan", "offsite"]),
        building: z.string().trim().optional().nullable(),
        room: z.string().trim().optional().nullable(),
        climateControlled: z.boolean().default(true),
      }),
    )
    .min(1, "At least one initial storage or gallery location is required"),
  staff: z
    .array(
      z.object({
        fullName: z.string().trim().min(2),
        email: z.string().trim().email(),
        role: z.enum(["registrar", "curator", "conservator", "viewer"]),
        temporaryPassword: z.string().min(12, "Temporary password must be at least 12 characters"),
      }),
    )
    .optional()
    .default([]),
  insurancePolicy: z
    .object({
      policyNumber: z.string().trim().min(1),
      insurerName: z.string().trim().min(1),
      coverageAmount: z
        .union([z.number(), z.string().trim().min(1)])
        .transform((v, ctx) => {
          try {
            const norm = normalizeDecimalMoney(v, { maxFractionDigits: 4 });
            if (decimalToScaledBigInt(norm) <= 0n) {
              ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Coverage amount must be greater than zero." });
              return z.NEVER;
            }
            return norm;
          } catch (err) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: err instanceof Error ? err.message : "Invalid decimal coverage amount.",
            });
            return z.NEVER;
          }
        }),
      startDate: z.string().trim().refine(isCalendarDate, "Insurance start date is not a real calendar date."),
      endDate: z.string().trim().refine(isCalendarDate, "Insurance end date is not a real calendar date."),
    })
    .optional()
    .nullable(),
  emergencyPlan: z
    .object({
      planCode: z.string().trim().min(1),
      title: z.string().trim().min(1),
      riskAssessmentSummary: z.string().trim().min(1),
      salvageInstructions: z.string().trim().min(1),
    })
    .optional()
    .nullable(),
});

router.post("/onboarding/complete", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const parsed = onboardingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: inputIssue(parsed.error, "Please complete all required onboarding fields."),
        code: "VALIDATION_ERROR",
      });
      return;
    }
    const d = parsed.data;
    if (d.insurancePolicy && d.insurancePolicy.endDate < d.insurancePolicy.startDate) {
      res.status(400).json({
        error: "Insurance policy endDate must be on or after startDate.",
        code: "INVALID_DATE_RANGE",
      });
      return;
    }

    const current = await ensureSettingsRow();
    const actorName = req.operator?.user.fullName ?? "Super Admin";

    // R09: Lock org_settings row and refuse onboarding replay once initialized
    const result = await db.transaction(async (tx) => {
      await lockManager(tx,req.operator!);
      const [lockedSettings] = await tx
        .select()
        .from(orgSettingsTable)
        .where(eq(orgSettingsTable.id, current.id))
        .for("update")
        .limit(1);

      if (lockedSettings?.onboardingCompleted) {
        throw Object.assign(
          new Error("Initial installation onboarding has already been completed. Use Settings to make auditable updates."),
          { statusCode: 409, code: "ALREADY_ONBOARDED" },
        );
      }

      // K16 & R19-05: Strictly validate ISO 4217 currency code during onboarding AND enforce currency lock when records exist
      const checkedOnboardCurrency = validateSupportedCurrencyCode(d.currencyCode??lockedSettings?.currencyCode??"");
      if (!checkedOnboardCurrency.valid) {
        throw Object.assign(new Error(checkedOnboardCurrency.error), {
          statusCode: 400,
          code: "VALIDATION_ERROR",
        });
      }
      const reqCurrencyCode = requireCurrency(checkedOnboardCurrency.code);
      const reqCurrencySymbol = d.currencySymbol?.trim() || (reqCurrencyCode===lockedSettings?.currencyCode?lockedSettings.currencySymbol:reqCurrencyCode);
      if (reqCurrencySymbol.length < 1 || reqCurrencySymbol.length > 8) {
        throw Object.assign(new Error("Currency symbol must be between 1 and 8 non-whitespace characters."), {
          statusCode: 400,
          code: "VALIDATION_ERROR",
        });
      }
      const baseCode = (lockedSettings?.currencyCode ?? current.currencyCode).trim().toUpperCase();
      const baseSymbol = (lockedSettings?.currencySymbol ?? current.currencySymbol).trim();
      if ((reqCurrencyCode !== baseCode || reqCurrencySymbol !== baseSymbol) && (await hasFinancialRecords(tx))) {
        throw Object.assign(
          new Error(
            `Base financial currency is locked to ${baseCode} while collection records, valuations, or insurance policies exist.`,
          ),
          { statusCode: 409, code: "CURRENCY_LOCKED" },
        );
      }

      // K16: Validate publicBaseUrl scheme during onboarding
      let safePublicBaseUrl: string | null = null;
      if (d.publicBaseUrl && d.publicBaseUrl.trim()) {
        let u: URL;
        try {
          u = new URL(d.publicBaseUrl.trim());
        } catch {
          throw Object.assign(new Error("Public base URL must be a valid http:// or https:// URL."), {
            statusCode: 400,
            code: "VALIDATION_ERROR",
          });
        }
        if (u.protocol !== "http:" && u.protocol !== "https:") {
          throw Object.assign(new Error("Public base URL must use http:// or https:// protocol."), {
            statusCode: 400,
            code: "VALIDATION_ERROR",
          });
        }
        safePublicBaseUrl = d.publicBaseUrl.trim();
      }

      const [updatedSettings] = await tx
        .update(orgSettingsTable)
        .set({
          organizationName: d.organizationName,
          institutionType: d.institutionType,
          regionCountry: d.regionCountry,
          currencyCode: reqCurrencyCode,
          currencySymbol: reqCurrencySymbol,
          timezone: d.timezone,
          locale: d.locale,
          taxLabel: d.taxLabel,
          taxRatePct: d.taxRatePct,
          publicPortalTitle: d.publicPortalTitle || `${d.organizationName} Public Collection`,
          publicBaseUrl: safePublicBaseUrl,
          onboardingCompleted: true,
          onboardingCompletedAt: new Date(),
          onboardingCompletedBy: actorName,
          updatedAt: new Date(),
        })
        .where(eq(orgSettingsTable.id, current.id))
        .returning();

      let locationsCreated = 0;
      for (const loc of d.locations) {
        const code = loc.code.toUpperCase();
        const [exists] = await tx.select({ id: locationsTable.id }).from(locationsTable).where(eq(locationsTable.code, code)).limit(1);
        if (!exists) {
          await tx.insert(locationsTable).values({
            name: loc.name,
            code,
            locationType: loc.locationType,
            building: loc.building || "Main Building",
            room: loc.room || null,
            temperatureTargetC: loc.climateControlled ? 20 : null,
            humidityTargetPct: loc.climateControlled ? 50 : null,
            securityTier: loc.locationType === "storage_vault" ? "tier_1_high_security" : "tier_2_restricted",
          });
          locationsCreated += 1;
        }
      }

      let staffCreated = 0;
      for (const member of d.staff) {
        const normalizedEmail = member.email.toLowerCase();
        const [exists] = await tx.select({ id: orgUsersTable.id }).from(orgUsersTable).where(eq(orgUsersTable.email, normalizedEmail)).limit(1);
        if (!exists) {
          await tx.insert(orgUsersTable).values({
            fullName: member.fullName,
            email: normalizedEmail,
            role: member.role,
            passwordHash: await hashPassword(member.temporaryPassword),
            mustChangePassword: true,
            status: "active",
          });
          staffCreated += 1;
        }
      }

      if (d.insurancePolicy) {
        requireCurrencyScale(d.insurancePolicy.coverageAmount, reqCurrencyCode);
        await tx.insert(insurancePoliciesTable).values({
          policyNumber: d.insurancePolicy.policyNumber,
          insurerName: d.insurancePolicy.insurerName,
          insuredParty: d.organizationName,
          coverageType: "all_risks",
          coverageAmount: d.insurancePolicy.coverageAmount,
          currency: reqCurrencyCode,
          startDate: d.insurancePolicy.startDate,
          endDate: d.insurancePolicy.endDate,
          status: "active",
        });
      }

      if (d.emergencyPlan) {
        await tx.insert(emergencyPlansTable).values({
          planCode: d.emergencyPlan.planCode,
          title: d.emergencyPlan.title,
          version: "1.0",
          riskAssessmentSummary: d.emergencyPlan.riskAssessmentSummary,
          salvageInstructions: d.emergencyPlan.salvageInstructions,
          ownerName: actorName,
          status: "active",
        });
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: "System Settings",
        action: "COMPLETE_ONBOARDING",
        entityType: "settings",
        entityId: updatedSettings!.id,
        summary: `Completed initial installation onboarding for ${d.organizationName} (${locationsCreated} locations, ${staffCreated} staff accounts).`,
      });

      return { settings: updatedSettings!, locationsCreated, staffCreated };
    });

    res.json({
      ...result.settings,
      onboardingCompletedAt: result.settings.onboardingCompletedAt?.toISOString() ?? null,
      updatedAt: result.settings.updatedAt.toISOString(),
      locationsCreated: result.locationsCreated,
      staffCreated: result.staffCreated,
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

export default router;
