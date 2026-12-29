export const SUPPORTED_LANGUAGE_CODES = ["en", "fa", "ar", "fr", "de", "nl", "it", "es"] as const;
export type SupportedLanguageCode = (typeof SUPPORTED_LANGUAGE_CODES)[number];

export const CUSTOM_LANGUAGES_META_KEY = "__custom_languages__";
export const MAX_CUSTOM_LANGUAGES = 20;

export interface CustomLanguageMeta {
  code: string;
  label: string;
  nativeLabel: string;
  dir: "ltr" | "rtl";
}

const SUPPORTED_SET = new Set<string>(SUPPORTED_LANGUAGE_CODES);
const CUSTOM_LANG_CODE_RE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/;
const FORBIDDEN_LANG_CODES = new Set([
  "__proto__",
  "constructor",
  "prototype",
  CUSTOM_LANGUAGES_META_KEY,
  ...SUPPORTED_LANGUAGE_CODES,
]);

export function isValidCustomLanguageCode(raw: string): boolean {
  const code = raw.trim().toLowerCase();
  if (!CUSTOM_LANG_CODE_RE.test(code)) return false;
  return !FORBIDDEN_LANG_CODES.has(code);
}

export function parseCustomLanguagesFromOverrides(
  overrides: Record<string, Record<string, string>> | null | undefined,
): CustomLanguageMeta[] {
  const metaMap = overrides?.[CUSTOM_LANGUAGES_META_KEY];
  if (!metaMap || typeof metaMap !== "object") return [];
  const result: CustomLanguageMeta[] = [];
  for (const [code, rawJson] of Object.entries(metaMap)) {
    if (!isValidCustomLanguageCode(code) || typeof rawJson !== "string") continue;
    try {
      const parsed = JSON.parse(rawJson) as Partial<CustomLanguageMeta>;
      const label = typeof parsed.label === "string" ? parsed.label.trim().slice(0, 60) : "";
      const nativeLabel = typeof parsed.nativeLabel === "string" ? parsed.nativeLabel.trim().slice(0, 60) : "";
      const dir = parsed.dir === "rtl" ? "rtl" : "ltr";
      if (!label) continue;
      result.push({ code, label, nativeLabel: nativeLabel || label, dir });
    } catch {
      // Ignore malformed entry safely
    }
  }
  return result.sort((a, b) => a.label.localeCompare(b.label));
}

export function getCustomLanguageCodeSet(
  overrides: Record<string, Record<string, string>> | null | undefined,
): Set<string> {
  return new Set(parseCustomLanguagesFromOverrides(overrides).map((l) => l.code));
}

export function normalizeLanguageCode(
  raw?: string | null,
  customCodes?: ReadonlySet<string>,
): string {
  if (!raw) return "en";
  const full = raw.trim().toLowerCase();
  if (customCodes?.has(full)) return full;
  const base = full.split(/[-_]/)[0] ?? "";
  if (SUPPORTED_SET.has(base)) return base as SupportedLanguageCode;
  if (customCodes?.has(base)) return base;
  return "en";
}

export function resolveDefaultLanguage(): SupportedLanguageCode {
  const code = normalizeLanguageCode(process.env["MONDOIR_DEFAULT_LANGUAGE"]);
  return SUPPORTED_SET.has(code) ? (code as SupportedLanguageCode) : "en";
}
