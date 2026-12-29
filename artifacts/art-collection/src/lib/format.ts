import { say, serverText } from "./i18n/phrase.ts";
import { format, parseISO, isValid } from "date-fns";

export interface FormatConfig {
  currencyCode: string;
  currencySymbol: string;
  locale: string;
  dateFormat: string;
  timezone: string;
  regionCountry: string;
  taxLabel: string;
  taxRatePct: number;
}

import { AED_SIGN } from "../../../../lib/currency-display.mts";
export { AED_SIGN };

export function currencySign(cfg?: { currencyCode?: string | null; currencySymbol?: string | null } | null): string {
  const code = cfg?.currencyCode || activeConfig.currencyCode || "";
  const sym = cfg?.currencySymbol || activeConfig.currencySymbol || "";
  if (code.toUpperCase() === "AED") return AED_SIGN;
  return sym || code;
}

// Neutral until the organisation's settings load.
let activeConfig: FormatConfig = {
  currencyCode: "",
  currencySymbol: "",
  locale: "en",
  dateFormat: "d MMM yyyy",
  timezone: "UTC",
  regionCountry: "",
  taxLabel: "Tax",
  taxRatePct: 0,
};

export function setActiveFormatConfig(next: Partial<FormatConfig>) {
  activeConfig = { ...activeConfig, ...next };
}

export function getActiveFormatConfig(): FormatConfig {
  return activeConfig;
}

export const COMMON_CURRENCIES = [
  "AED", "USD", "EUR", "GBP", "CHF", "JPY", "CAD", "AUD", "SGD", "HKD",
  "SAR", "QAR", "KWD", "BHD", "OMR", "EGP", "CNY", "INR", "IRR", "TRY",
  "SEK", "NOK", "DKK", "ZAR",
] as const;

const DECIMAL_SCALE = 4;
const SCALE_FACTOR = 10000n;
const DECIMAL_RE = /^\s*([+-])?(\d+)(?:\.(\d+))?\s*$/;

function toScaledBigInt(v: string | number): bigint | null {
  const raw = typeof v === "number"
    ? (Number.isFinite(v) ? v.toFixed(DECIMAL_SCALE) : "")
    : v.trim().replace(/,/g, "");
  const m = DECIMAL_RE.exec(raw);
  if (!m) return null;
  const sign = m[1] === "-" ? -1n : 1n;
  const intPart = m[2].replace(/^0+(?=\d)/, "");
  const fracPadded = (m[3] ?? "").slice(0, DECIMAL_SCALE).padEnd(DECIMAL_SCALE, "0");
  return sign * (BigInt(intPart) * SCALE_FACTOR + BigInt(fracPadded));
}

function fromScaledBigInt(val: bigint): string {
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const intPart = abs / SCALE_FACTOR;
  const frac = (abs % SCALE_FACTOR).toString().padStart(DECIMAL_SCALE, "0").replace(/0+$/, "");
  const fracOut = frac.length === 0 ? "" : frac.length === 1 ? `${frac}0` : frac;
  const prefix = neg && abs > 0n ? "-" : "";
  return fracOut ? `${prefix}${intPart.toString()}.${fracOut}` : `${prefix}${intPart.toString()}`;
}

export function sumDecimalMoney(values: Array<string | number | null | undefined>): string {
  let acc = 0n;
  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    const scaled = toScaledBigInt(v);
    if (scaled !== null) acc += scaled;
  }
  return fromScaledBigInt(acc);
}

export function groupDecimalByCurrency<T>(
  items: T[],
  getAmount: (item: T) => string | number | null | undefined,
  getCurrency: (item: T) => string | null | undefined,
): Array<{ currency: string; total: string }> {
  const map = new Map<string, bigint>();
  for (const item of items) {
    const raw = getAmount(item);
    if (raw === null || raw === undefined || raw === "") continue;
    const scaled = toScaledBigInt(raw);
    if (scaled === null) continue;
    const curr = (getCurrency(item) ?? "").trim().toUpperCase();
    map.set(curr, (map.get(curr) ?? 0n) + scaled);
  }
  return Array.from(map.entries()).map(([currency, scaled]) => ({
    currency,
    total: fromScaledBigInt(scaled),
  }));
}

export { displayMoney, currencyLabel } from "../../../../lib/currency-display.mts";

export function fmtDate(v?: string | null, pattern?: string): string {
  if (!v) return "Not set";
  const d = parseISO(v);
  if (!isValid(d)) return v;
  const pat = pattern ?? activeConfig.dateFormat ?? "d MMM yyyy";
  if (pat === "jalali") {
    try {
      return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(d);
    } catch {
      return format(d, "d MMM yyyy");
    }
  }
  if (pat === "jalali-numeric") {
    try {
      return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(d);
    } catch {
      return format(d, "yyyy-MM-dd");
    }
  }
  return format(d, pat);
}

export function human(v?: string | null): string {
  if (!v) return "Unspecified";
  return v.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function errMsg(e: unknown): string {
  const anyE = e as { data?: { error?: string } | null; message?: string } | null;
  const sent = anyE?.data?.error;
  return sent ? serverText(sent) : (anyE?.message ?? say("Request failed"));
}

/** Today where the organisation is, not in UTC. */
export const today = () => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: activeConfig.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};
export const n = (v: string) => (v.trim() ? v.trim() : null);
export const num = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));

export const ARTWORK_STATUSES = ["accessioned", "on_display", "in_storage", "on_loan_out", "on_loan_in", "in_conservation", "deaccessioned"];
export const CLASSIFICATIONS = ["Painting", "Sculpture", "Ceramics", "Photography", "Works on Paper", "Calligraphy", "Textile", "Decorative Arts", "Manuscript", "Installation", "Mixed Media"];
export const GRADES = ["excellent", "good", "fair", "poor", "critical"];
export const LEGAL = ["permanent_collection", "loan_in", "temporary_deposit", "deaccessioned"];
export const LOCATION_TYPES = ["storage_vault", "gallery", "conservation_lab", "external_loan", "quarantine", "transit"];
export const SECURITY = ["tier_1_high_security", "tier_2_restricted", "tier_3_standard"];
export const LOAN_STATUSES = ["requested", "approved", "active", "returned", "cancelled"];
export const TREATMENT = ["none", "planned", "in_progress", "completed"];
export const PRIORITIES = ["routine", "low", "medium", "high", "urgent"];
export const VAL_TYPES = ["insurance", "market_appraisal", "customs", "institutional_audit"];
export const ENTRY_REASONS = ["acquisition", "deposit", "loan_in", "examination", "conservation"];
export const EXIT_REASONS = ["loan_out", "return_to_owner", "conservation", "deaccession", "dispatch"];
export const VAT = [
  "Standard institutional VAT/Tax basis",
  "Zero-rated cultural import / museum exemption",
  "Out of scope: permanent collection asset",
  "Free zone / customs bonded transfer",
];
export const RIGHTS_STATEMENTS = [
  "CC0 1.0 Public Domain",
  "CC BY 4.0",
  "CC BY-NC 4.0",
  "Institution-Owned - Cleared for Publication",
  "Licensed for Publication - Permission Granted",
  "In Copyright - All Rights Reserved (Not Cleared for Publication)",
  "In Copyright - Artist Estate (Not Cleared for Publication)",
  "Rights Unknown - Not Cleared for Publication",
];

export const CURRENCY_PRESETS = [
  { code: "EUR", symbol: "€", get label() { return say("Euro (EUR)"); }, country: "France", locale: "fr-FR", timezone: "Europe/Paris", dateFormat: "dd/MM/yyyy", taxLabel: "TVA (France)", taxRatePct: 20, language: "fr" },
  { code: "IRR", symbol: "ریال", get label() { return say("Iranian Rial (IRR)"); }, country: "Iran", locale: "fa-IR", timezone: "Asia/Tehran", dateFormat: "jalali", taxLabel: "مالیات بر ارزش افزوده (VAT)", taxRatePct: 10, language: "fa" },
  { code: "JPY", symbol: "¥", get label() { return say("Japanese Yen (JPY)"); }, country: "Japan", locale: "ja-JP", timezone: "Asia/Tokyo", dateFormat: "yyyy-MM-dd", taxLabel: "Consumption Tax", taxRatePct: 10, language: "en" },
  { code: "QAR", symbol: "QAR", get label() { return say("Qatari Riyal (QAR)"); }, country: "Qatar", locale: "en-AE", timezone: "Asia/Qatar", dateFormat: "d MMM yyyy", taxLabel: "Tax Exempt", taxRatePct: 0, language: "ar" },
  { code: "SAR", symbol: "SAR", get label() { return say("Saudi Riyal (SAR)"); }, country: "Saudi Arabia", locale: "ar-AE", timezone: "Asia/Riyadh", dateFormat: "d MMM yyyy", taxLabel: "KSA VAT", taxRatePct: 15, language: "ar" },
  { code: "CHF", symbol: "CHF", get label() { return say("Swiss Franc (CHF)"); }, country: "Switzerland", locale: "de-CH", timezone: "Europe/Zurich", dateFormat: "dd.MM.yyyy", taxLabel: "Swiss MWST/TVA", taxRatePct: 8.1, language: "de" },
  { code: "AED", symbol: AED_SIGN, label: `UAE Dirham (${AED_SIGN})`, country: "United Arab Emirates", locale: "en-AE", timezone: "Asia/Dubai", dateFormat: "d MMM yyyy", taxLabel: "UAE VAT", taxRatePct: 5, language: "en" },
  { code: "GBP", symbol: "£", get label() { return say("British Pound (GBP)"); }, country: "United Kingdom", locale: "en-GB", timezone: "Europe/London", dateFormat: "d MMM yyyy", taxLabel: "UK VAT", taxRatePct: 20, language: "en" },
  { code: "USD", symbol: "$", get label() { return say("US Dollar (USD)"); }, country: "United States", locale: "en-US", timezone: "America/New_York", dateFormat: "MMM d, yyyy", taxLabel: "US Sales Tax", taxRatePct: 0, language: "en" },
];

export function tone(v: string): "ok" | "warn" | "bad" | "info" | "neutral" {
  const s = v.toLowerCase();
  if (["excellent", "good", "active", "accessioned", "on_display", "completed", "returned", "approved", "complete", "healthy", "entry", "super_admin", "published", "unlimited"].includes(s)) return "ok";
  if (["fair", "requested", "planned", "in_progress", "medium", "in_conservation", "partial", "open", "on_loan_out", "on_loan_in", "registrar", "curator", "conservator"].includes(s)) return "warn";
  if (["poor", "critical", "urgent", "high", "overdue", "deaccessioned", "cancelled", "expired", "invalid", "gap", "exit", "suspended", "revoked"].includes(s)) return "bad";
  if (["in_storage", "low", "viewer", "draft"].includes(s)) return "info";
  return "neutral";
}

/** A file size in the unit a person would choose. */
export function fmtBytes(bytes: number): string {
  if (bytes < 1024 ** 2) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
