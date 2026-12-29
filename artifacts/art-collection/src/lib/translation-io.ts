import { getEnglishEnums, getEnglishErrors, getEnglishStrings, loadLocale, type LanguageOption } from "@/lib/i18n";
import { flattenGuidebookToKeys, loadGuidebook } from "@/lib/i18n/guidebook";

export const MAX_TRANSLATION_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_UI_TRANSLATION_LEN = 500;
export const MAX_GUIDEBOOK_TRANSLATION_LEN = 1500;

export interface ParsedLanguageJsonResult {
  entries: Record<string, string>;
  oversized: Array<{ key: string; length: number; max: number }>;
  unknownKeys: string[];
  invalidTypes: Array<{ key: string; actualType: string }>;
  placeholderMismatches: Array<{ key: string; expected: string[]; actual: string[] }>;
}

function extractPlaceholders(s: string): string[] {
  const found = new Set<string>();
  for (const m of s.matchAll(/\{\{(\w+)\}\}|\{(\w+)\}/g)) {
    const name = m[1] || m[2];
    if (name) found.add(name);
  }
  return Array.from(found).sort();
}

export function downloadJsonFile(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * R18-07: Lossless round-trip export using the SELECTED locale's actual UI, enum, error,
 * and guidebook defaults overlaid with saved/draft overrides (never replacing built-in
 * localized non-UI strings with English).
 */
export async function exportLanguageJson(
  langOption: LanguageOption | { code: string; label: string; nativeLabel: string; dir: "ltr" | "rtl" },
  allUiKeys: string[],
  enStrings: Record<string, string>,
  uiDefaults: Record<string, string>,
  draft: Record<string, string>,
): Promise<void> {
  const [localeBundle, localeGuidebook, enGuidebook] = await Promise.all([
    loadLocale(langOption.code),
    loadGuidebook(langOption.code),
    loadGuidebook("en"),
  ]);
  const enEnums = getEnglishEnums();
  const enErrors = getEnglishErrors();
  const enGbFlat = flattenGuidebookToKeys(enGuidebook);
  const localeGbFlat = flattenGuidebookToKeys(localeGuidebook);

  const strings: Record<string, string> = {};
  const entries: Record<string, { english: string; translation: string }> = {};
  for (const key of allUiKeys) {
    const val = (draft[key] && draft[key]!.trim()) ? draft[key]! : (uiDefaults[key] ?? enStrings[key] ?? "");
    strings[key] = val;
    entries[key] = { english: enStrings[key] ?? "", translation: val };
  }
  const enums: Record<string, string> = {};
  for (const [k, enDef] of Object.entries(enEnums)) {
    enums[k] = draft[`enum.${k}`]?.trim() || localeBundle.enums[k] || enDef;
  }
  const errors: Record<string, string> = {};
  for (const [k, enDef] of Object.entries(enErrors)) {
    errors[k] = draft[`err.${k}`]?.trim() || localeBundle.errors[k] || enDef;
  }
  const guidebook: Record<string, string> = {};
  for (const [k, enDef] of Object.entries(enGbFlat)) {
    guidebook[k] = draft[k]?.trim() || localeGbFlat[k] || enDef;
  }
  downloadJsonFile(`mondoir-translations-${langOption.code}.json`, {
    schemaVersion: 2,
    code: langOption.code,
    language: langOption.code,
    label: langOption.label,
    nativeLabel: langOption.nativeLabel,
    dir: langOption.dir,
    strings,
    enums,
    errors,
    guidebook,
    entries,
  });
}

/**
 * Download a blank custom-language JSON template containing ALL 848 canonical keys
 * (UI strings, enum labels, error messages, and Guidebook prose).
 */
export async function downloadCustomLanguageTemplate(): Promise<void> {
  const enStrings = getEnglishStrings();
  const enEnums = getEnglishEnums();
  const enErrors = getEnglishErrors();
  const enGuidebook = await loadGuidebook("en");
  const guidebookStrings = flattenGuidebookToKeys(enGuidebook);
  downloadJsonFile("mondoir-language-template.json", {
    schemaVersion: 2,
    _instructions:
      "1) Change code (supported BCP-47 subset: 2-3 letters plus optional subtag e.g. 'tr', 'ru', 'ja', 'ur', 'pt-br'), label, nativeLabel, and dir ('ltr' or 'rtl'). 2) Translate values in 'strings' (max 500 chars), 'enums' (max 500 chars), 'errors' (max 500 chars), and 'guidebook' (max 1500 chars). Keep keys and {placeholders} unchanged. 3) Import via Settings -> Institutional Language & Terminology -> Add Language.",
    code: "tr",
    label: "Turkish",
    nativeLabel: "Türkçe",
    dir: "ltr",
    strings: enStrings,
    enums: enEnums,
    errors: enErrors,
    guidebook: guidebookStrings,
  });
}

/**
 * R17-07 & R18-07: Strictly validate and parse UI + enum + error + Guidebook (gb.*) entries.
 * Never silently truncates, flags non-string values explicitly, rejects unknown keys,
 * and enforces exact {placeholder} parity (including newly introduced placeholders on plain strings).
 */
export function parseLanguageJsonEntries(
  raw: Record<string, unknown>,
  enStrings: Record<string, string>,
  validGuidebookKeys?: Record<string, string>,
): ParsedLanguageJsonResult {
  const enEnums = getEnglishEnums();
  const enErrors = getEnglishErrors();
  const entries: Record<string, string> = {};
  const oversized: Array<{ key: string; length: number; max: number }> = [];
  const unknownKeys: string[] = [];
  const invalidTypes: Array<{ key: string; actualType: string }> = [];
  const placeholderMismatches: Array<{ key: string; expected: string[]; actual: string[] }> = [];

  const checkAndAdd = (key: string, rawVal: unknown, englishSource: string | undefined, maxLen: number) => {
    if (englishSource === undefined) {
      unknownKeys.push(key);
      return;
    }
    if (typeof rawVal !== "string") {
      invalidTypes.push({ key, actualType: rawVal === null ? "null" : Array.isArray(rawVal) ? "array" : typeof rawVal });
      return;
    }
    const val = rawVal.trim();
    if (!val) return;
    if (val.length > maxLen) {
      oversized.push({ key, length: val.length, max: maxLen });
      return;
    }
    const exp = extractPlaceholders(englishSource);
    const act = extractPlaceholders(val);
    if (exp.length !== act.length || exp.some((p, i) => p !== act[i])) {
      placeholderMismatches.push({ key, expected: exp, actual: act });
      return;
    }
    entries[key] = val;
  };

  const META_KEYS = new Set([
    "schemaVersion", "code", "language", "label", "nativeLabel", "dir",
    "strings", "entries", "overrides", "enums", "errors", "guidebook",
  ]);

  if (raw["strings"] && typeof raw["strings"] === "object" && !Array.isArray(raw["strings"])) {
    for (const [k, v] of Object.entries(raw["strings"] as Record<string, unknown>)) {
      const src = k.startsWith("gb.")
        ? validGuidebookKeys?.[k]
        : k.startsWith("enum.")
          ? enEnums[k.slice(5)]
          : k.startsWith("err.")
            ? enErrors[k.slice(4)]
            : enStrings[k];
      checkAndAdd(k, v, src, k.startsWith("gb.") ? MAX_GUIDEBOOK_TRANSLATION_LEN : MAX_UI_TRANSLATION_LEN);
    }
  } else if (raw["entries"] && typeof raw["entries"] === "object" && !Array.isArray(raw["entries"])) {
    for (const [k, item] of Object.entries(raw["entries"] as Record<string, { translation?: unknown }>)) {
      const src = k.startsWith("gb.") ? validGuidebookKeys?.[k] : enStrings[k];
      checkAndAdd(k, item?.translation, src, k.startsWith("gb.") ? MAX_GUIDEBOOK_TRANSLATION_LEN : MAX_UI_TRANSLATION_LEN);
    }
  } else {
    const srcObj =
      raw["overrides"] && typeof raw["overrides"] === "object" && !Array.isArray(raw["overrides"])
        ? (raw["overrides"] as Record<string, unknown>)
        : raw;
    for (const [k, v] of Object.entries(srcObj)) {
      if (k.startsWith("_") || META_KEYS.has(k)) continue;
      const src = k.startsWith("gb.")
        ? validGuidebookKeys?.[k]
        : k.startsWith("enum.")
          ? enEnums[k.slice(5)]
          : k.startsWith("err.")
            ? enErrors[k.slice(4)]
            : enStrings[k];
      checkAndAdd(k, v, src, k.startsWith("gb.") ? MAX_GUIDEBOOK_TRANSLATION_LEN : MAX_UI_TRANSLATION_LEN);
    }
  }

  if (raw["enums"] && typeof raw["enums"] === "object" && !Array.isArray(raw["enums"])) {
    for (const [k, v] of Object.entries(raw["enums"] as Record<string, unknown>)) {
      const clean = k.startsWith("enum.") ? k.slice(5) : k;
      checkAndAdd(`enum.${clean}`, v, enEnums[clean], MAX_UI_TRANSLATION_LEN);
    }
  }

  if (raw["errors"] && typeof raw["errors"] === "object" && !Array.isArray(raw["errors"])) {
    for (const [k, v] of Object.entries(raw["errors"] as Record<string, unknown>)) {
      const clean = k.startsWith("err.") ? k.slice(4) : k;
      checkAndAdd(`err.${clean}`, v, enErrors[clean], MAX_UI_TRANSLATION_LEN);
    }
  }

  if (raw["guidebook"] && typeof raw["guidebook"] === "object" && !Array.isArray(raw["guidebook"])) {
    for (const [k, v] of Object.entries(raw["guidebook"] as Record<string, unknown>)) {
      const key = k.startsWith("gb.") ? k : `gb.${k}`;
      const src = validGuidebookKeys ? validGuidebookKeys[key] : undefined;
      checkAndAdd(key, v, src, MAX_GUIDEBOOK_TRANSLATION_LEN);
    }
  }

  return { entries, oversized, unknownKeys, invalidTypes, placeholderMismatches };
}

export function getLanguageJsonValidationError(parsed: ParsedLanguageJsonResult): string | null {
  if (parsed.invalidTypes.length > 0) {
    const first = parsed.invalidTypes[0]!;
    return `Key "${first.key}" must be a string (received ${first.actualType}).`;
  }
  if (parsed.oversized.length > 0) {
    const first = parsed.oversized[0]!;
    return `Key "${first.key}" is ${first.length} chars (max ${first.max}). Fix oversized strings instead of truncating.`;
  }
  if (parsed.placeholderMismatches.length > 0) {
    const first = parsed.placeholderMismatches[0]!;
    return `Placeholder mismatch in "${first.key}": expected {${first.expected.join(", ")}}, got {${first.actual.join(", ")}}.`;
  }
  if (parsed.unknownKeys.length > 0) {
    const preview = parsed.unknownKeys.slice(0, 3).join(", ");
    const more = parsed.unknownKeys.length > 3 ? ` (+${parsed.unknownKeys.length - 3} more)` : "";
    return `Unknown translation key(s): ${preview}${more}.`;
  }
  return null;
}
