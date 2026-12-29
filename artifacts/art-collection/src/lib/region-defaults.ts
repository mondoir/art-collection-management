import { say } from "./i18n/phrase.ts";
/**
 * Regional intelligence for Mondoir Collection Manager:
 * - Maps countries and languages to their canonical currency, timezone, number format, calendar, and tax defaults.
 * - Provides human-readable number format options instead of raw BCP-47 locale codes.
 * - Detects the user's local region from browser timezone and navigator.languages (100% offline/on-premise safe).
 */

export interface RegionProfile {
  country: string;
  currencyCode: string;
  currencySymbol: string;
  locale: string;
  timezone: string;
  dateFormat: string;
  taxLabel: string;
  taxRatePct: number;
  language?: string;
}

export const NUMBER_FORMAT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "en", label: "1,234.56" },
  { value: "de-DE", label: "1.234,56" },
  { value: "fr-FR", label: "1 234,56" },
  { value: "de-CH", label: "1'234.56" },
  { value: "en-IN", label: "12,34,567.89" },
  { value: "en-US", get label() { return say("1,234.56 (en-US)"); } },
  { value: "en-GB", get label() { return say("1,234.56 (en-GB)"); } },
  { value: "en-AE", get label() { return say("1,234.56 (en-AE)"); } },
  { value: "ar-AE", label: "١٬٢٣٤٫٥٦" },
  { value: "fa-IR", label: "۱٬۲۳۴٫۵۶" },
  { value: "ja-JP", get label() { return say("1,234.56 (ja-JP)"); } },
];

export const COUNTRY_PROFILES: Record<string, RegionProfile> = {
  "United Arab Emirates": {
    country: "United Arab Emirates",
    currencyCode: "AED",
    currencySymbol: "\u20C3",
    locale: "en-AE",
    timezone: "Asia/Dubai",
    dateFormat: "d MMM yyyy",
    taxLabel: "UAE VAT",
    taxRatePct: 5,
    language: "en",
  },
  Iran: {
    country: "Iran",
    currencyCode: "IRR",
    currencySymbol: "ریال",
    locale: "fa-IR",
    timezone: "Asia/Tehran",
    dateFormat: "jalali",
    taxLabel: "مالیات بر ارزش افزوده (VAT)",
    taxRatePct: 10,
    language: "fa",
  },
  "Saudi Arabia": {
    country: "Saudi Arabia",
    currencyCode: "SAR",
    currencySymbol: "SAR",
    locale: "ar-AE",
    timezone: "Asia/Riyadh",
    dateFormat: "d MMM yyyy",
    taxLabel: "KSA VAT",
    taxRatePct: 15,
    language: "ar",
  },
  Qatar: {
    country: "Qatar",
    currencyCode: "QAR",
    currencySymbol: "QAR",
    locale: "en-AE",
    timezone: "Asia/Qatar",
    dateFormat: "d MMM yyyy",
    taxLabel: "Tax Exempt",
    taxRatePct: 0,
    language: "ar",
  },
  Kuwait: {
    country: "Kuwait",
    currencyCode: "KWD",
    currencySymbol: "KWD",
    locale: "en-AE",
    timezone: "Asia/Kuwait",
    dateFormat: "d MMM yyyy",
    taxLabel: "Tax Exempt",
    taxRatePct: 0,
    language: "ar",
  },
  Bahrain: {
    country: "Bahrain",
    currencyCode: "BHD",
    currencySymbol: "BHD",
    locale: "en-AE",
    timezone: "Asia/Bahrain",
    dateFormat: "d MMM yyyy",
    taxLabel: "Bahrain VAT",
    taxRatePct: 10,
    language: "ar",
  },
  Oman: {
    country: "Oman",
    currencyCode: "OMR",
    currencySymbol: "OMR",
    locale: "en-AE",
    timezone: "Asia/Muscat",
    dateFormat: "d MMM yyyy",
    taxLabel: "Oman VAT",
    taxRatePct: 5,
    language: "ar",
  },
  "United Kingdom": {
    country: "United Kingdom",
    currencyCode: "GBP",
    currencySymbol: "£",
    locale: "en-GB",
    timezone: "Europe/London",
    dateFormat: "d MMM yyyy",
    taxLabel: "UK VAT",
    taxRatePct: 20,
    language: "en",
  },
  "United States": {
    country: "United States",
    currencyCode: "USD",
    currencySymbol: "$",
    locale: "en-US",
    timezone: "America/New_York",
    dateFormat: "MMM d, yyyy",
    taxLabel: "US Sales Tax",
    taxRatePct: 0,
    language: "en",
  },
  France: {
    country: "France",
    currencyCode: "EUR",
    currencySymbol: "€",
    locale: "fr-FR",
    timezone: "Europe/Paris",
    dateFormat: "dd/MM/yyyy",
    taxLabel: "TVA (France)",
    taxRatePct: 20,
    language: "fr",
  },
  Germany: {
    country: "Germany",
    currencyCode: "EUR",
    currencySymbol: "€",
    locale: "de-DE",
    timezone: "Europe/Berlin",
    dateFormat: "dd.MM.yyyy",
    taxLabel: "MwSt (DE)",
    taxRatePct: 19,
    language: "de",
  },
  Switzerland: {
    country: "Switzerland",
    currencyCode: "CHF",
    currencySymbol: "CHF",
    locale: "de-CH",
    timezone: "Europe/Zurich",
    dateFormat: "dd.MM.yyyy",
    taxLabel: "Swiss MWST/TVA",
    taxRatePct: 8.1,
    language: "de",
  },
  Netherlands: {
    country: "Netherlands",
    currencyCode: "EUR",
    currencySymbol: "€",
    locale: "de-DE",
    timezone: "Europe/Amsterdam",
    dateFormat: "dd/MM/yyyy",
    taxLabel: "BTW (NL)",
    taxRatePct: 21,
    language: "nl",
  },
  Italy: {
    country: "Italy",
    currencyCode: "EUR",
    currencySymbol: "€",
    locale: "de-DE",
    timezone: "Europe/Rome",
    dateFormat: "dd/MM/yyyy",
    taxLabel: "IVA (IT)",
    taxRatePct: 22,
    language: "it",
  },
  Spain: {
    country: "Spain",
    currencyCode: "EUR",
    currencySymbol: "€",
    locale: "de-DE",
    timezone: "Europe/Madrid",
    dateFormat: "dd/MM/yyyy",
    taxLabel: "IVA (ES)",
    taxRatePct: 21,
    language: "es",
  },
  Japan: {
    country: "Japan",
    currencyCode: "JPY",
    currencySymbol: "¥",
    locale: "ja-JP",
    timezone: "Asia/Tokyo",
    dateFormat: "yyyy-MM-dd",
    taxLabel: "Consumption Tax",
    taxRatePct: 10,
    language: "en",
  },
  Turkey: {
    country: "Turkey",
    currencyCode: "TRY",
    currencySymbol: "₺",
    locale: "de-DE",
    timezone: "Europe/Istanbul",
    dateFormat: "dd.MM.yyyy",
    taxLabel: "KDV (TR)",
    taxRatePct: 20,
    language: "en",
  },
  Egypt: {
    country: "Egypt",
    currencyCode: "EGP",
    currencySymbol: "EGP",
    locale: "ar-AE",
    timezone: "Africa/Cairo",
    dateFormat: "dd/MM/yyyy",
    taxLabel: "Egypt VAT",
    taxRatePct: 14,
    language: "ar",
  },
  Canada: {
    country: "Canada",
    currencyCode: "CAD",
    currencySymbol: "CA$",
    locale: "en-US",
    timezone: "America/Toronto",
    dateFormat: "yyyy-MM-dd",
    taxLabel: "GST/HST",
    taxRatePct: 5,
    language: "en",
  },
  Australia: {
    country: "Australia",
    currencyCode: "AUD",
    currencySymbol: "A$",
    locale: "en-GB",
    timezone: "Australia/Sydney",
    dateFormat: "d MMM yyyy",
    taxLabel: "Australia GST",
    taxRatePct: 10,
    language: "en",
  },
  Singapore: {
    country: "Singapore",
    currencyCode: "SGD",
    currencySymbol: "S$",
    locale: "en-GB",
    timezone: "Asia/Singapore",
    dateFormat: "d MMM yyyy",
    taxLabel: "Singapore GST",
    taxRatePct: 9,
    language: "en",
  },
};

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  "Asia/Dubai": "United Arab Emirates",
  "Asia/Tehran": "Iran",
  "Asia/Riyadh": "Saudi Arabia",
  "Asia/Qatar": "Qatar",
  "Asia/Kuwait": "Kuwait",
  "Asia/Bahrain": "Bahrain",
  "Asia/Muscat": "Oman",
  "Europe/London": "United Kingdom",
  "America/New_York": "United States",
  "America/Chicago": "United States",
  "America/Denver": "United States",
  "America/Los_Angeles": "United States",
  "Europe/Paris": "France",
  "Europe/Berlin": "Germany",
  "Europe/Zurich": "Switzerland",
  "Europe/Amsterdam": "Netherlands",
  "Europe/Rome": "Italy",
  "Europe/Madrid": "Spain",
  "Asia/Tokyo": "Japan",
  "Europe/Istanbul": "Turkey",
  "Africa/Cairo": "Egypt",
  "America/Toronto": "Canada",
  "Australia/Sydney": "Australia",
  "Asia/Singapore": "Singapore",
};

export function getCountryProfile(country: string): RegionProfile | null {
  return COUNTRY_PROFILES[country] ?? null;
}

/**
 * The country of the browser's time zone, worked out offline. A language is
 * spoken in many places, so it suggests none.
 */
export function detectLocalRegion(): RegionProfile | null {
  try {
    const country = TIMEZONE_TO_COUNTRY[Intl.DateTimeFormat().resolvedOptions().timeZone];
    return country ? (COUNTRY_PROFILES[country] ?? null) : null;
  } catch {
    return null;
  }
}
