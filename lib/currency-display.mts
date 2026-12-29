// ISO 4217 accounting units, not CLDR cash conventions (notably IQD and COP).
export const AED_SIGN = "\u20C3";

export function currencyLabel(currency: string | null | undefined): string {
  const code = currency?.trim().toUpperCase() ?? "";
  return code === "AED" ? AED_SIGN : code;
}

import { minorUnits, storedCurrency } from "./currency-catalogue.mjs";
const formatters = new Map<string, Intl.NumberFormat>();
const defaultLocale = "en-US";
const maximumCachedFormats = 128;

function formatter(
  locale: string,
  currency: string,
  digits: number,
  amountOnly: boolean,
) {
  const key = JSON.stringify([locale, currency, digits, amountOnly]);
  const cached = formatters.get(key);
  if (cached) return cached;
  const options: Intl.NumberFormatOptions = {
    style: amountOnly ? "decimal" : "currency",
    currency,
    currencyDisplay: "code",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  };
  let result: Intl.NumberFormat;
  try {
    result = new Intl.NumberFormat(locale, options);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    result = new Intl.NumberFormat(defaultLocale, options);
  }
  if (formatters.size >= maximumCachedFormats) formatters.clear();
  formatters.set(key, result);
  return result;
}

/** Display only. Pass canonical decimals, never formatted text, into calculations or exports. */
export function displayMoney(
  value: string | number | null | undefined,
  currency: string | null | undefined,
  locale = defaultLocale,
  amountOnly = false,
): string {
  const match = /^([+-]?)(\d+)(?:\.(\d{1,4}))?$/.exec(
    String(value ?? "").trim(),
  );
  if (!match) return "Not valued";
  const code = storedCurrency(currency);
  if (!code) return "Currency unavailable";
  // Withdrawn codes have no current precision: retain every stored decimal.
  const digits = minorUnits[code] ?? (match[3]?.length ?? 0);
  const fmt = formatter(locale, code, digits, amountOnly);
  // Round magnitude half up before localization. Even engines that coerce decimal
  // strings to doubles in Intl must preserve 18-digit amounts and larger totals.
  const unit = 10n ** BigInt(digits);
  const fraction = match[3] ?? "";
  const minor =
    BigInt(match[2]) * unit +
    BigInt(fraction.slice(0, digits).padEnd(digits, "0") || "0") +
    (fraction.charAt(digits) >= "5" ? 1n : 0n);
  const whole = minor / unit;
  const signed =
    match[1] === "-" && minor !== 0n ? (whole === 0n ? -0 : -whole) : whole;
  const parts = fmt.formatToParts(signed);
  for (const part of parts) {
    if (part.type === "currency") part.value = currencyLabel(code);
  }
  if (digits === 0 || minor % unit === 0n) return parts.map(p => p.value).join("");
  // Localize the fractional digits separately, retaining leading zeroes and RTL marks.
  const tail = formatter(locale, code, digits, true)
    .formatToParts(unit + (minor % unit))
    .filter((part) => part.type === "integer")
    .map((part) => part.value)
    .join("");
  const localized = Array.from(tail).slice(-digits).join("");
  return parts
    .map((part) => (part.type === "fraction" ? localized : part.value))
    .join("");
}
