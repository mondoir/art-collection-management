import { human } from "@/lib/format";
import { enCore, type EnCoreKey } from "./locales/en/core";
import { enModules, enEnums, enErrors, type EnModulesKey } from "./locales/en/modules";
import {
  SUPPORTED_LANGUAGES,
  SUPPORTED_LANGUAGE_SET,
  getAvailableLanguages,
  getCustomLanguages,
  isRtlLanguage,
  normalizeLangCode,
  parseCustomLanguagesFromOverrides,
  setCustomLanguages,
  type BuiltInLanguage,
  type LanguageOption,
  type SupportedLanguage,
} from "./types";

export type TranslationKey = EnCoreKey | EnModulesKey;

export interface LoadedLocale {
  strings: Record<TranslationKey, string>;
  enums: Record<string, string>;
  errors: Record<string, string>;
}

const EN_BUNDLE: LoadedLocale = {
  strings: { ...enCore, ...enModules },
  enums: enEnums,
  errors: enErrors,
};

const localeCache = new Map<string, LoadedLocale>([["en", EN_BUNDLE]]);
let customOverrides: Record<string, Record<string, string>> = {};

export function setTranslationOverrides(next: Record<string, Record<string, string>> | null | undefined): void {
  customOverrides = next && typeof next === "object" ? next : {};
  setCustomLanguages(parseCustomLanguagesFromOverrides(customOverrides));
}

export function getTranslationOverrides(): Record<string, Record<string, string>> {
  return customOverrides;
}

export function getEnglishStrings(): Record<TranslationKey, string> {
  return EN_BUNDLE.strings;
}

export async function getDefaultStringsForLanguage(rawLang: string): Promise<Record<TranslationKey, string>> {
  const bundle = await loadLocale(rawLang);
  return bundle.strings;
}

const LOCALE_LOADERS: Record<Exclude<BuiltInLanguage, "en">, () => Promise<LoadedLocale>> = {
  ar: async () => {
    const [{ arCore }, { arModules, arEnums, arErrors }] = await Promise.all([
      import("./locales/ar/core"),
      import("./locales/ar/modules"),
    ]);
    return { strings: { ...arCore, ...arModules }, enums: arEnums, errors: arErrors };
  },
  fa: async () => {
    const [{ faCore }, { faModules, faEnums, faErrors }] = await Promise.all([
      import("./locales/fa/core"),
      import("./locales/fa/modules"),
    ]);
    return { strings: { ...faCore, ...faModules }, enums: faEnums, errors: faErrors };
  },
  fr: async () => {
    const [{ frCore }, { frModules, frEnums, frErrors }] = await Promise.all([
      import("./locales/fr/core"),
      import("./locales/fr/modules"),
    ]);
    return { strings: { ...frCore, ...frModules }, enums: frEnums, errors: frErrors };
  },
  de: async () => {
    const [{ deCore }, { deModules, deEnums, deErrors }] = await Promise.all([
      import("./locales/de/core"),
      import("./locales/de/modules"),
    ]);
    return { strings: { ...deCore, ...deModules }, enums: deEnums, errors: deErrors };
  },
  nl: async () => {
    const [{ nlCore }, { nlModules, nlEnums, nlErrors }] = await Promise.all([
      import("./locales/nl/core"),
      import("./locales/nl/modules"),
    ]);
    return { strings: { ...nlCore, ...nlModules }, enums: nlEnums, errors: nlErrors };
  },
  it: async () => {
    const [{ itCore }, { itModules, itEnums, itErrors }] = await Promise.all([
      import("./locales/it/core"),
      import("./locales/it/modules"),
    ]);
    return { strings: { ...itCore, ...itModules }, enums: itEnums, errors: itErrors };
  },
  es: async () => {
    const [{ esCore }, { esModules, esEnums, esErrors }] = await Promise.all([
      import("./locales/es/core"),
      import("./locales/es/modules"),
    ]);
    return { strings: { ...esCore, ...esModules }, enums: esEnums, errors: esErrors };
  },
};

export async function loadLocale(rawLang: string): Promise<LoadedLocale> {
  const code = normalizeLangCode(rawLang);
  if (code === "en" || !SUPPORTED_LANGUAGE_SET.has(code)) return EN_BUNDLE;
  const cached = localeCache.get(code);
  if (cached) return cached;
  const loader = LOCALE_LOADERS[code as Exclude<BuiltInLanguage, "en">];
  if (!loader) return EN_BUNDLE;
  const [bundle, { catalogueEnums }] = await Promise.all([loader(), import("./catalogue-enums")]);
  const loaded = { ...bundle, enums: { ...catalogueEnums(code), ...bundle.enums } };
  localeCache.set(code, loaded);
  return loaded;
}

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template
    .replace(/\{\{(\w+)\}\}/g, (_, k: string) => (params[k] !== undefined ? String(params[k]) : `{{${k}}}`))
    .replace(/\{(\w+)\}/g, (_, k: string) => (params[k] !== undefined ? String(params[k]) : `{${k}}`));
}

export function translate(
  lang: string,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const code = normalizeLangCode(lang);
  const override = customOverrides[code]?.[key];
  const bundle = localeCache.get(code) ?? EN_BUNDLE;
  const raw = (override && override.trim()) ? override : (bundle.strings[key] ?? EN_BUNDLE.strings[key] ?? key);
  return interpolate(raw, params);
}

export function translateEnum(lang: string, value?: string | null): string {
  if (!value) return "";
  const code = normalizeLangCode(lang);
  const bundle = localeCache.get(code) ?? EN_BUNDLE;
  const key = value.trim().toLowerCase();
  const override = customOverrides[code]?.[`enum.${key}`];
  if (override && override.trim()) return override;
  return bundle.enums[key] ?? EN_BUNDLE.enums[key] ?? human(value);
}

export function translateError(lang: string, err: unknown, fallback?: string): string {
  const code = normalizeLangCode(lang);
  const bundle = localeCache.get(code) ?? EN_BUNDLE;
  const errObj = err as {
    code?: string;
    data?: { code?: string; error?: string };
    response?: { data?: { code?: string; error?: string } };
    message?: string;
  } | null;
  const serverCode = errObj?.data?.code ?? errObj?.response?.data?.code ?? errObj?.code;
  if (serverCode) {
    const override = customOverrides[code]?.[`err.${serverCode}`];
    if (override && override.trim()) return override;
    if (bundle.errors[serverCode] || EN_BUNDLE.errors[serverCode]) {
      return bundle.errors[serverCode] ?? EN_BUNDLE.errors[serverCode]!;
    }
  }
  const rawMsg = errObj?.data?.error ?? errObj?.response?.data?.error ?? errObj?.message;
  if (typeof rawMsg === "string" && rawMsg.trim()) return rawMsg;
  return fallback ?? bundle.errors["INTERNAL_ERROR"] ?? EN_BUNDLE.errors["INTERNAL_ERROR"]!;
}

export function getEnglishEnums(): Record<string, string> {
  return EN_BUNDLE.enums;
}

export function getEnglishErrors(): Record<string, string> {
  return EN_BUNDLE.errors;
}

export {
  SUPPORTED_LANGUAGES,
  getAvailableLanguages,
  getCustomLanguages,
  isRtlLanguage,
  normalizeLangCode,
  parseCustomLanguagesFromOverrides,
  setCustomLanguages,
};
export type { BuiltInLanguage, LanguageOption, SupportedLanguage };
