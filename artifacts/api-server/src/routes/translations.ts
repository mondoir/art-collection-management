import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, orgSettingsTable } from "@workspace/db";
import { requirePermission } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import {
  CUSTOM_LANGUAGES_META_KEY,
  MAX_CUSTOM_LANGUAGES,
  getCustomLanguageCodeSet,
  isValidCustomLanguageCode,
  parseCustomLanguagesFromOverrides,
} from "../lib/i18n";
import canonicalTranslationKeys from "../lib/canonical-translation-keys.json";
import { ensureSettingsRow } from "./settings";

const router: IRouter = Router();

const CANONICAL_PLACEHOLDERS = canonicalTranslationKeys as Record<string, string[]>;
const TRANSLATION_KEY_RE = /^[a-zA-Z0-9_.-]{1,80}$/;
// Texts of a product licence screen that no longer exists. Language files made
// before its removal still contain them: they are left out, not refused.
const RETIRED_TRANSLATION_KEY_RE =
  /^(lic[A-Z]\w*|perpetualLicenseLabel|usrDomainLock|sysPerpetualOwnership|enum\.perpetual|gb\.perm\.canManageLicense)$/;
const FORBIDDEN_TRANSLATION_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SUPPORTED_TRANSLATION_LANGS = new Set(["en", "ar", "fa", "fr", "de", "nl", "it", "es"]);

function extractPlaceholders(s: string): string[] {
  const found = new Set<string>();
  for (const m of s.matchAll(/\{\{(\w+)\}\}|\{(\w+)\}/g)) {
    const name = m[1] || m[2];
    if (name) found.add(name);
  }
  return Array.from(found).sort();
}

export function sanitizeTranslationEntries(
  rawOverrides: unknown,
): { ok: true; cleaned: Record<string, string> } | { ok: false; error: string } {
  if (!rawOverrides || typeof rawOverrides !== "object" || Array.isArray(rawOverrides)) {
    return { ok: false, error: "Expected a key-value object of translation strings." };
  }
  const entries = Object.entries(rawOverrides as Record<string, unknown>);
  if (entries.length > 2500) {
    return { ok: false, error: "Too many translation overrides in a single language (max 2500)." };
  }
  const cleaned: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [k, v] of entries) {
    if (!TRANSLATION_KEY_RE.test(k) || FORBIDDEN_TRANSLATION_KEYS.has(k)) {
      return { ok: false, error: `Invalid translation key "${k}".` };
    }
    if (RETIRED_TRANSLATION_KEY_RE.test(k)) continue;
    if (!Object.prototype.hasOwnProperty.call(CANONICAL_PLACEHOLDERS, k)) {
      return { ok: false, error: `Unknown translation key "${k}".` };
    }
    if (typeof v !== "string") {
      return { ok: false, error: `Translation value for "${k}" must be a string (received ${v === null ? "null" : typeof v}).` };
    }
    const trimmed = v.trim();
    if (!trimmed) continue;
    const maxLen = k.startsWith("gb.") ? 1500 : 500;
    if (trimmed.length > maxLen) {
      return { ok: false, error: `Translation value for "${k}" is ${trimmed.length} characters (max ${maxLen}).` };
    }
    const expectedPh = CANONICAL_PLACEHOLDERS[k]!;
    const actualPh = extractPlaceholders(trimmed);
    if (expectedPh.length !== actualPh.length || expectedPh.some((p, i) => p !== actualPh[i])) {
      return {
        ok: false,
        error: `Placeholder mismatch for "${k}": expected [${expectedPh.join(", ")}], got [${actualPh.join(", ")}].`,
      };
    }
    cleaned[k] = trimmed;
  }
  return { ok: true, cleaned };
}

router.get("/settings/translations", async (_req, res, next) => {
  try {
    const row = await ensureSettingsRow();
    res.json({
      translationOverrides: row.translationOverrides ?? {},
      customLanguages: parseCustomLanguagesFromOverrides(row.translationOverrides),
      updatedAt: row.updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/settings/translations/custom-languages", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawCode = typeof body["code"] === "string" ? body["code"].trim().toLowerCase() : "";
    const label = typeof body["label"] === "string" ? body["label"].trim() : "";
    const nativeLabel = typeof body["nativeLabel"] === "string" ? body["nativeLabel"].trim() : "";
    const dir = body["dir"] === "rtl" ? "rtl" : body["dir"] === "ltr" ? "ltr" : null;

    if (!isValidCustomLanguageCode(rawCode)) {
      res.status(400).json({
        error: `Invalid or reserved language code "${rawCode}". Use a 2-3 letter BCP-47 code such as "tr", "ru", "ja", "ur", or "pt-br" (built-in languages cannot be overwritten).`,
        code: "INVALID_LANGUAGE",
      });
      return;
    }
    if (!label || label.length > 60) {
      res.status(400).json({ error: "Language English name is required (max 60 characters).", code: "VALIDATION_ERROR" });
      return;
    }
    if (nativeLabel.length > 60) {
      res.status(400).json({ error: "Language native name must be 60 characters or fewer.", code: "VALIDATION_ERROR" });
      return;
    }
    if (!dir) {
      res.status(400).json({ error: 'Text direction "dir" must be "ltr" or "rtl".', code: "VALIDATION_ERROR" });
      return;
    }

    const rawStrings = body["strings"] ?? body["overrides"] ?? {};
    const sanitized = sanitizeTranslationEntries(rawStrings);
    if (!sanitized.ok) {
      res.status(400).json({ error: sanitized.error, code: "VALIDATION_ERROR" });
      return;
    }

    const expectedUpdatedAt =
      typeof body["expectedUpdatedAt"] === "string" ? body["expectedUpdatedAt"].trim() : "";
    const replaceExisting = body["replaceExisting"] === true;

    const current = await ensureSettingsRow();
    const { updated, nextAll } = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(orgSettingsTable)
        .where(eq(orgSettingsTable.id, current.id))
        .for("update");
      const serverUpdatedAt = locked?.updatedAt?.toISOString();
      if (!expectedUpdatedAt) {
        throw Object.assign(
          new Error("Missing expectedUpdatedAt revision token. Reload the latest settings before adding a custom language."),
          { statusCode: 409, code: "REVISION_REQUIRED", serverUpdatedAt },
        );
      }
      if (serverUpdatedAt && serverUpdatedAt !== expectedUpdatedAt) {
        throw Object.assign(
          new Error("Another administrator saved translation changes while you were editing. Refresh and retry."),
          { statusCode: 409, code: "REVISION_CONFLICT", serverUpdatedAt },
        );
      }
      const merged: Record<string, Record<string, string>> = {
        ...(locked?.translationOverrides ?? {}),
      };
      const existingMeta: Record<string, string> = { ...(merged[CUSTOM_LANGUAGES_META_KEY] ?? {}) };
      // R17-07: Reject duplicate custom language code with 409 unless caller explicitly passes replaceExisting: true
      if (existingMeta[rawCode] && !replaceExisting) {
        throw Object.assign(
          new Error(`Custom language "${rawCode}" already exists. Edit it in the editor or confirm replacement explicitly.`),
          { statusCode: 409, code: "DUPLICATE_LANGUAGE", serverUpdatedAt },
        );
      }
      if (!existingMeta[rawCode] && Object.keys(existingMeta).length >= MAX_CUSTOM_LANGUAGES) {
        throw Object.assign(
          new Error(`Maximum of ${MAX_CUSTOM_LANGUAGES} custom languages reached. Delete an unused custom language first.`),
          { statusCode: 400, code: "VALIDATION_ERROR" },
        );
      }
      existingMeta[rawCode] = JSON.stringify({
        code: rawCode,
        label,
        nativeLabel: nativeLabel || label,
        dir,
      });
      merged[CUSTOM_LANGUAGES_META_KEY] = existingMeta;
      merged[rawCode] = sanitized.cleaned;

      const [row] = await tx
        .update(orgSettingsTable)
        .set({ translationOverrides: merged, updatedAt: new Date() })
        .where(eq(orgSettingsTable.id, current.id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "System Settings",
        action: "ADD_CUSTOM_LANGUAGE",
        entityType: "settings",
        entityId: row!.id,
        summary: `Added/updated custom institutional language "${label}" (${rawCode}, ${dir.toUpperCase()}) with ${Object.keys(sanitized.cleaned).length} translated terms.`,
      });

      return { updated: row!, nextAll: merged };
    });

    res.status(201).json({
      language: { code: rawCode, label, nativeLabel: nativeLabel || label, dir },
      customLanguages: parseCustomLanguagesFromOverrides(nextAll),
      translationOverrides: nextAll,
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

router.delete("/settings/translations/custom-languages/:lang", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const rawLang = String(req.params["lang"] ?? "").trim().toLowerCase();
    if (!isValidCustomLanguageCode(rawLang)) {
      res.status(400).json({ error: `Cannot delete built-in or invalid language "${rawLang}".`, code: "INVALID_LANGUAGE" });
      return;
    }
    const rawExpected =
      typeof (req.body as { expectedUpdatedAt?: unknown } | undefined)?.expectedUpdatedAt === "string"
        ? String((req.body as { expectedUpdatedAt?: string }).expectedUpdatedAt).trim()
        : typeof req.query["expectedUpdatedAt"] === "string"
          ? req.query["expectedUpdatedAt"].trim()
          : null;

    const current = await ensureSettingsRow();
    const txResult = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(orgSettingsTable)
        .where(eq(orgSettingsTable.id, current.id))
        .for("update");
      const serverUpdatedAt = locked?.updatedAt?.toISOString();
      if (!rawExpected) {
        return { missingRevision: true as const, currentUpdatedAt: serverUpdatedAt };
      }
      if (serverUpdatedAt && serverUpdatedAt !== rawExpected) {
        return { conflict: true as const, currentUpdatedAt: serverUpdatedAt };
      }
      const merged: Record<string, Record<string, string>> = {
        ...(locked?.translationOverrides ?? {}),
      };
      const existingMeta: Record<string, string> = { ...(merged[CUSTOM_LANGUAGES_META_KEY] ?? {}) };
      if (!existingMeta[rawLang]) {
        return { notFound: true as const };
      }
      delete existingMeta[rawLang];
      if (Object.keys(existingMeta).length > 0) {
        merged[CUSTOM_LANGUAGES_META_KEY] = existingMeta;
      } else {
        delete merged[CUSTOM_LANGUAGES_META_KEY];
      }
      delete merged[rawLang];

      const resetActiveLang = locked?.language === rawLang;
      const [row] = await tx
        .update(orgSettingsTable)
        .set({
          translationOverrides: merged,
          ...(resetActiveLang ? { language: "en" } : {}),
          updatedAt: new Date(),
        })
        .where(eq(orgSettingsTable.id, current.id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "System Settings",
        action: "DELETE_CUSTOM_LANGUAGE",
        entityType: "settings",
        entityId: row!.id,
        summary: `Removed custom institutional language "${rawLang}"${resetActiveLang ? " and reset active UI language to English" : ""}.`,
      });

      return { conflict: false as const, notFound: false as const, updated: row!, nextAll: merged, resetActiveLang };
    });

    if ("missingRevision" in txResult && txResult.missingRevision) {
      res.status(409).json({
        error: "Missing expectedUpdatedAt revision token. Reload the latest translations before deleting a custom language.",
        code: "REVISION_REQUIRED",
        currentUpdatedAt: txResult.currentUpdatedAt,
      });
      return;
    }
    if ("conflict" in txResult && txResult.conflict) {
      res.status(409).json({
        error: "Translations were modified by another administrator. Reload before deleting this language.",
        code: "REVISION_CONFLICT",
        currentUpdatedAt: txResult.currentUpdatedAt,
      });
      return;
    }
    if ("notFound" in txResult && txResult.notFound) {
      res.status(404).json({ error: `Custom language "${rawLang}" was not found.`, code: "NOT_FOUND" });
      return;
    }

    res.json({
      deleted: rawLang,
      resetActiveLang: txResult.resetActiveLang,
      customLanguages: parseCustomLanguagesFromOverrides(txResult.nextAll),
      translationOverrides: txResult.nextAll,
      updatedAt: txResult.updated.updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.put("/settings/translations/:lang", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const rawLang = String(req.params["lang"] ?? "").trim().toLowerCase();
    const sanitized = sanitizeTranslationEntries((req.body as { overrides?: unknown })?.overrides);
    if (!sanitized.ok) {
      res.status(400).json({ error: sanitized.error, code: "VALIDATION_ERROR" });
      return;
    }
    const cleaned = sanitized.cleaned;

    const expectedUpdatedAt =
      typeof (req.body as Record<string, unknown>)?.["expectedUpdatedAt"] === "string"
        ? String((req.body as Record<string, unknown>)["expectedUpdatedAt"]).trim()
        : "";

    const current = await ensureSettingsRow();
    const { updated, nextAll } = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(orgSettingsTable)
        .where(eq(orgSettingsTable.id, current.id))
        .for("update");
      const serverUpdatedAt = locked?.updatedAt?.toISOString();
      // R17-07: Validate custom language existence AND require revision token INSIDE the FOR UPDATE lock
      const customLangCodes = getCustomLanguageCodeSet(locked?.translationOverrides);
      if (!SUPPORTED_TRANSLATION_LANGS.has(rawLang) && !customLangCodes.has(rawLang)) {
        throw Object.assign(
          new Error(`Unsupported or deleted language code "${rawLang}".`),
          { statusCode: 400, code: "INVALID_LANGUAGE", serverUpdatedAt },
        );
      }
      if (!expectedUpdatedAt) {
        throw Object.assign(
          new Error("Missing expectedUpdatedAt revision token. Reload translations before saving."),
          { statusCode: 409, code: "REVISION_REQUIRED", serverUpdatedAt },
        );
      }
      if (serverUpdatedAt && serverUpdatedAt !== expectedUpdatedAt) {
        throw Object.assign(
          new Error("Another administrator saved translation changes while you were editing. Refresh the page to review the latest terms before saving."),
          { statusCode: 409, code: "REVISION_CONFLICT", serverUpdatedAt },
        );
      }
      const merged: Record<string, Record<string, string>> = {
        ...(locked?.translationOverrides ?? {}),
      };
      if (Object.keys(cleaned).length > 0) {
        merged[rawLang] = cleaned;
      } else {
        delete merged[rawLang];
      }
      const [row] = await tx
        .update(orgSettingsTable)
        .set({ translationOverrides: merged, updatedAt: new Date() })
        .where(eq(orgSettingsTable.id, current.id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "System Settings",
        action: "UPDATE_TRANSLATIONS",
        entityType: "settings",
        entityId: row!.id,
        summary: `Updated custom institutional translations for language "${rawLang}" (${Object.keys(cleaned).length} overridden terms).`,
      });

      return { updated: row!, nextAll: merged };
    });
    const lang = rawLang;

    res.json({
      lang,
      overrides: nextAll[lang] ?? {},
      customLanguages: parseCustomLanguagesFromOverrides(nextAll),
      translationOverrides: nextAll,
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

router.delete("/settings/translations/:lang", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const rawLang = String(req.params["lang"] ?? "").trim().toLowerCase();
    const rawExpected =
      typeof (req.body as { expectedUpdatedAt?: unknown } | undefined)?.expectedUpdatedAt === "string"
        ? String((req.body as { expectedUpdatedAt?: string }).expectedUpdatedAt).trim()
        : typeof req.query["expectedUpdatedAt"] === "string"
          ? req.query["expectedUpdatedAt"].trim()
          : "";
    const current = await ensureSettingsRow();
    const txResult = await db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(orgSettingsTable)
        .where(eq(orgSettingsTable.id, current.id))
        .for("update");
      const serverUpdatedAt = locked?.updatedAt?.toISOString();
      const customLangCodes = getCustomLanguageCodeSet(locked?.translationOverrides);
      if (!SUPPORTED_TRANSLATION_LANGS.has(rawLang) && !customLangCodes.has(rawLang)) {
        return { invalidLang: true as const };
      }
      if (!rawExpected || (serverUpdatedAt && serverUpdatedAt !== rawExpected)) {
        return { conflict: true as const, currentUpdatedAt: serverUpdatedAt };
      }
      const merged: Record<string, Record<string, string>> = {
        ...(locked?.translationOverrides ?? {}),
      };
      delete merged[rawLang];
      const [row] = await tx
        .update(orgSettingsTable)
        .set({ translationOverrides: merged, updatedAt: new Date() })
        .where(eq(orgSettingsTable.id, current.id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "System Settings",
        action: "RESET_TRANSLATIONS",
        entityType: "settings",
        entityId: row!.id,
        summary: `Reset custom institutional translations for language "${rawLang}" back to built-in defaults.`,
      });

      return { conflict: false as const, invalidLang: false as const, updated: row!, nextAll: merged };
    });
    const lang = rawLang;

    if ("invalidLang" in txResult && txResult.invalidLang) {
      res.status(400).json({ error: `Unsupported or deleted language code "${rawLang}".`, code: "INVALID_LANGUAGE" });
      return;
    }
    if (txResult.conflict) {
      res.status(409).json({
        error: "Translations were modified by another administrator. Reload the latest translations before resetting.",
        code: "REVISION_CONFLICT",
        currentUpdatedAt: txResult.currentUpdatedAt,
      });
      return;
    }
    const { updated, nextAll } = txResult;

    res.json({ lang, overrides: {}, translationOverrides: nextAll, updatedAt: updated.updatedAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

export default router;
