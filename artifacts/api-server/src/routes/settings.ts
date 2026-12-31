import { Router, type IRouter } from "express";
import currencyRepair from "./currency-repair";
import { ensureOrganisation, requireCurrency } from "../lib/organisation-currency";
import { eq, sql } from "drizzle-orm";
import { db, orgSettingsTable, artworksTable, valuationsTable, insurancePoliciesTable } from "@workspace/db";
import { UpdateOrgSettingsBody } from "@workspace/api-zod";
import { regionalProblem } from "../lib/regional-input";
import { requirePermission } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { getCustomLanguageCodeSet, normalizeLanguageCode, parseCustomLanguagesFromOverrides } from "../lib/i18n";
import { validateSupportedCurrencyCode } from "../lib/migration-mapper";
import { requireRevision } from "../lib/revision";
import onboarding from "./settings/onboarding";

const router: IRouter = Router();

router.use(currencyRepair);
router.use(onboarding);

export async function ensureSettingsRow(){
  const rows=await db.select().from(orgSettingsTable).limit(2);
  if(rows.length===1)return rows[0]!;
  return db.transaction(tx=>ensureOrganisation(tx));
}

export async function hasFinancialRecords(txOrDb: Pick<typeof db, "select">): Promise<boolean> {
  const [artRow] = await txOrDb.select({ c: sql<number>`count(*)::int` }).from(artworksTable);
  if ((artRow?.c ?? 0) > 0) return true;
  const [valRow] = await txOrDb.select({ c: sql<number>`count(*)::int` }).from(valuationsTable);
  if ((valRow?.c ?? 0) > 0) return true;
  const [insRow] = await txOrDb.select({ c: sql<number>`count(*)::int` }).from(insurancePoliciesTable);
  return (insRow?.c ?? 0) > 0;
}

router.get("/settings", async (_req, res, next) => {
  try {
    const row = await ensureSettingsRow();
    const currencyLocked = await hasFinancialRecords(db);
    res.json({
      ...row,
      customLanguages: parseCustomLanguagesFromOverrides(row.translationOverrides),
      currencyLocked,
      onboardingCompletedAt: row.onboardingCompletedAt ? row.onboardingCompletedAt.toISOString() : null,
      updatedAt: row.updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/settings", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const parsed = UpdateOrgSettingsBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid settings payload.", code: "VALIDATION_ERROR" });
      return;
    }
    const problem = regionalProblem(parsed.data);
    if (problem) {
      res.status(400).json({ error: problem, code: "VALIDATION_ERROR" });
      return;
    }

    const current = await ensureSettingsRow();
    const raw = (req.body ?? {}) as Record<string, unknown>;

    // R12-03 & R17-07: Transactional currency lock AND custom-language existence check inside FOR UPDATE lock
    const updated = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(orgSettingsTable)
        .where(eq(orgSettingsTable.id, current.id))
        .for("update")
        .limit(1);

      const base = locked ?? current;
      requireRevision(req.body, base.revision);
      const customLangCodes = getCustomLanguageCodeSet(base.translationOverrides);
      const normalizedLang =
        typeof parsed.data.language === "string"
          ? normalizeLanguageCode(parsed.data.language, customLangCodes)
          : undefined;

      // K15: Strictly validate and normalize currency, tax, URL, and institutionType BEFORE checking locks
      const ALLOWED_INSTITUTION_TYPES = new Set([
        "museum",
        "foundation",
        "gallery",
        "private_collection",
        "university_archive",
        "corporate",
      ]);

      let normalizedCurrencyCode: string | undefined;
      if (parsed.data.currencyCode !== undefined) {
        const checkedCurrency = validateSupportedCurrencyCode(parsed.data.currencyCode);
        if (!checkedCurrency.valid) {
          throw Object.assign(new Error(checkedCurrency.error), {
            statusCode: 400,
            code: "VALIDATION_ERROR",
          });
        }
        normalizedCurrencyCode = requireCurrency(checkedCurrency.code);
      }

      let normalizedCurrencySymbol: string | undefined;
      if (parsed.data.currencySymbol !== undefined) {
        normalizedCurrencySymbol = parsed.data.currencySymbol.trim();
        if (normalizedCurrencySymbol.length < 1 || normalizedCurrencySymbol.length > 8) {
          throw Object.assign(
            new Error("Currency symbol must be between 1 and 8 non-whitespace characters."),
            { statusCode: 400, code: "VALIDATION_ERROR" },
          );
        }
      }

      if (parsed.data.taxRatePct !== undefined) {
        const rate = Number(parsed.data.taxRatePct);
        if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
          throw Object.assign(
            new Error("Tax rate must be between 0% and 100%."),
            { statusCode: 400, code: "VALIDATION_ERROR" },
          );
        }
      }

      let normalizedPublicBaseUrl: string | null | undefined;
      if (parsed.data.publicBaseUrl !== undefined) {
        const trimmedUrl = (parsed.data.publicBaseUrl ?? "").trim();
        if (!trimmedUrl) {
          normalizedPublicBaseUrl = null;
        } else {
          let u: URL;
          try {
            u = new URL(trimmedUrl);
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
          normalizedPublicBaseUrl = trimmedUrl;
        }
      }

      let normalizedInstitutionType: string | undefined;
      if (raw["institutionType"] !== undefined) {
        const candidate = typeof raw["institutionType"] === "string" ? raw["institutionType"].trim() : "";
        if (!ALLOWED_INSTITUTION_TYPES.has(candidate)) {
          throw Object.assign(
            new Error("Invalid institutionType. Must be one of: museum, foundation, gallery, private_collection, university_archive, corporate."),
            { statusCode: 400, code: "VALIDATION_ERROR" },
          );
        }
        normalizedInstitutionType = candidate;
      }

      const changingCurrency =
        (normalizedCurrencyCode !== undefined && normalizedCurrencyCode !== base.currencyCode.trim().toUpperCase()) ||
        (normalizedCurrencySymbol !== undefined && normalizedCurrencySymbol !== base.currencySymbol.trim());

      if (changingCurrency && (await hasFinancialRecords(tx))) {
        throw Object.assign(
          new Error(
            `Base financial currency is locked to ${base.currencyCode} while collection records, valuations, or insurance policies exist. Changing interface language or locale does not alter monetary denomination.`,
          ),
          { statusCode: 409, code: "CURRENCY_LOCKED" },
        );
      }

      const harvest: { harvestEnabled?: boolean; harvestEmail?: string | null } = {};
      if (typeof raw["harvestEnabled"] === "boolean") harvest.harvestEnabled = raw["harvestEnabled"];
      if (raw["harvestEmail"] !== undefined) {
        const email = typeof raw["harvestEmail"] === "string" ? raw["harvestEmail"].trim() : "";
        if (email && (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)))
          throw Object.assign(new Error("Enter a valid contact email address."), { statusCode: 400, code: "VALIDATION_ERROR" });
        harvest.harvestEmail = email || null;
      }
      const address = normalizedPublicBaseUrl !== undefined ? normalizedPublicBaseUrl : base.publicBaseUrl;
      const contact = harvest.harvestEmail !== undefined ? harvest.harvestEmail : base.harvestEmail;
      if ((harvest.harvestEnabled ?? base.harvestEnabled) && (!address || !contact))
        throw Object.assign(new Error("Harvesting needs a public address and a contact email address."), { statusCode: 400, code: "VALIDATION_ERROR" });

      const [row] = await tx
        .update(orgSettingsTable)
        .set({
          ...parsed.data,
          ...(normalizedCurrencyCode !== undefined ? { currencyCode: normalizedCurrencyCode } : {}),
          ...(normalizedCurrencySymbol !== undefined ? { currencySymbol: normalizedCurrencySymbol } : {}),
          ...(normalizedPublicBaseUrl !== undefined ? { publicBaseUrl: normalizedPublicBaseUrl } : {}),
          ...(normalizedLang ? { language: normalizedLang } : {}),
          ...(normalizedInstitutionType ? { institutionType: normalizedInstitutionType } : {}),
          ...(typeof raw["vocabularyLookup"] === "boolean" ? { vocabularyLookup: raw["vocabularyLookup"] } : {}),
          ...harvest,
          updatedAt: new Date(),
        })
        .where(eq(orgSettingsTable.id, base.id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "System Settings",
        action: "UPDATE_SETTINGS",
        entityType: "settings",
        entityId: row!.id,
        summary: `Updated regional and currency settings (${row!.regionCountry}, ${row!.currencyCode}, ${row!.taxLabel} ${row!.taxRatePct}%).`,
        details: { ...parsed.data, ...harvest, ...(typeof raw["vocabularyLookup"] === "boolean" ? { vocabularyLookup: raw["vocabularyLookup"] } : {}) },
      });

      return row!;
    });

    const currencyLocked = await hasFinancialRecords(db);
    res.json({
      ...updated,
      currencyLocked,
      onboardingCompletedAt: updated.onboardingCompletedAt ? updated.onboardingCompletedAt.toISOString() : null,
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

export default router;
