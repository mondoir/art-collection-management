export type BuiltInLanguage = "en" | "fa" | "ar" | "fr" | "de" | "nl" | "it" | "es";
export type SupportedLanguage = BuiltInLanguage | (string & {});

export const CUSTOM_LANGUAGES_META_KEY = "__custom_languages__";

export interface LanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
  dir: "ltr" | "rtl";
  isCustom?: boolean;
}

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: "en", label: "English", nativeLabel: "English", dir: "ltr" },
  { code: "fa", label: "Persian (Farsi)", nativeLabel: "فارسی", dir: "rtl" },
  { code: "ar", label: "Arabic", nativeLabel: "العربية", dir: "rtl" },
  { code: "fr", label: "French", nativeLabel: "Français", dir: "ltr" },
  { code: "de", label: "German", nativeLabel: "Deutsch", dir: "ltr" },
  { code: "nl", label: "Dutch", nativeLabel: "Nederlands", dir: "ltr" },
  { code: "it", label: "Italian", nativeLabel: "Italiano", dir: "ltr" },
  { code: "es", label: "Spanish", nativeLabel: "Español", dir: "ltr" },
] as const;

export const SUPPORTED_LANGUAGE_SET = new Set<string>(SUPPORTED_LANGUAGES.map((l) => l.code));

const CUSTOM_LANG_CODE_RE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/;
let customLanguagesRegistry: LanguageOption[] = [];

export function parseCustomLanguagesFromOverrides(
  overrides: Record<string, Record<string, string>> | null | undefined,
): LanguageOption[] {
  const metaMap = overrides?.[CUSTOM_LANGUAGES_META_KEY];
  if (!metaMap || typeof metaMap !== "object") return [];
  const parsedList: LanguageOption[] = [];
  for (const [code, rawJson] of Object.entries(metaMap)) {
    const cleanCode = code.trim().toLowerCase();
    if (!CUSTOM_LANG_CODE_RE.test(cleanCode) || SUPPORTED_LANGUAGE_SET.has(cleanCode) || typeof rawJson !== "string") {
      continue;
    }
    try {
      const item = JSON.parse(rawJson) as Partial<LanguageOption>;
      const label = typeof item.label === "string" ? item.label.trim().slice(0, 60) : "";
      if (!label) continue;
      const nativeLabel = typeof item.nativeLabel === "string" && item.nativeLabel.trim() ? item.nativeLabel.trim().slice(0, 60) : label;
      const dir = item.dir === "rtl" ? "rtl" : "ltr";
      parsedList.push({ code: cleanCode, label, nativeLabel, dir, isCustom: true });
    } catch {
      // ignore malformed entry
    }
  }
  return parsedList.sort((a, b) => a.label.localeCompare(b.label));
}

export function setCustomLanguages(next: LanguageOption[]): void {
  customLanguagesRegistry = next.map((l) => ({ ...l, isCustom: true }));
}

export function getCustomLanguages(): readonly LanguageOption[] {
  return customLanguagesRegistry;
}

export function getAvailableLanguages(): LanguageOption[] {
  return [...SUPPORTED_LANGUAGES, ...customLanguagesRegistry];
}

export function normalizeLangCode(raw?: string | null): SupportedLanguage {
  if (!raw) return "en";
  const full = raw.trim().toLowerCase();
  if (customLanguagesRegistry.some((l) => l.code === full)) return full;
  const base = full.split(/[-_]/)[0] ?? "";
  if (SUPPORTED_LANGUAGE_SET.has(base)) return base as BuiltInLanguage;
  if (customLanguagesRegistry.some((l) => l.code === base)) return base;
  return "en";
}

export function isRtlLanguage(lang: string): boolean {
  const code = normalizeLangCode(lang);
  if (code === "ar" || code === "fa") return true;
  const custom = customLanguagesRegistry.find((l) => l.code === code);
  return custom?.dir === "rtl";
}
