/**
 * Exact fixed-point decimal monetary helpers backed by BigInt (scale = 4, matching PostgreSQL NUMERIC(18,4)).
 * Avoids IEEE-754 floating-point precision loss across API parsing, aggregation, and serialization.
 */

const DECIMAL_SCALE = 4;
const SCALE_FACTOR = 10000n;
const MAX_INT_DIGITS = 14; // NUMERIC(18, 4) -> 14 integer digits + 4 fractional digits
const DECIMAL_RE = /^\s*([+-])?(\d+)(?:\.(\d+))?\s*$/;

import { activeCurrency, minorUnits } from "../../../../lib/currency-catalogue.mjs";

export function isValidIsoCurrency(code: unknown): code is string {
  return activeCurrency(code) !== null;
}

export const parseCurrencyCodeOrNull = activeCurrency;

const GROUPED_DECIMAL_RE = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

/**
 * Convert a canonical decimal string (or finite number) to scaled BigInt (10^-4 units).
 * Throws on non-numeric input, invalid comma grouping, negative numbers (unless allowNegative),
 * excess fractional digits, or NUMERIC(18,4) overflow.
 */
export function decimalToScaledBigInt(
  input: string | number,
  opts: { allowNegative?: boolean; maxFractionDigits?: number } = {},
): bigint {
  const allowNegative = opts.allowNegative ?? false;
  const maxFrac = opts.maxFractionDigits ?? DECIMAL_SCALE;
  let raw: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) {
      throw new Error("Monetary amount must be a finite decimal value.");
    }
    if (!Number.isSafeInteger(Math.trunc(input))) {
      throw new Error("Numeric monetary input exceeds safe JavaScript integer precision; pass a canonical decimal string instead.");
    }
    // MCM-073-04: Never silently round exponent-form numeric inputs (e.g. 1e-7 -> 0.0000).
    // Reject scientific/exponent notation and require a canonical decimal string instead.
    raw = String(input);
    if (/[eE]/.test(raw)) {
      throw new Error(
        `Exponent-form numeric monetary value (${raw}) is not permitted; pass an exact canonical decimal string instead.`,
      );
    }
  } else if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed.includes(",")) {
      if (!GROUPED_DECIMAL_RE.test(trimmed)) {
        throw new Error(`Invalid monetary decimal grouping: "${trimmed}"`);
      }
      raw = trimmed.replace(/,/g, "");
    } else {
      raw = trimmed;
    }
  } else {
    throw new Error("Monetary amount must be a string or number.");
  }

  const m = DECIMAL_RE.exec(raw);
  if (!m) {
    throw new Error(`Invalid monetary decimal value: "${raw}"`);
  }
  const sign = m[1] === "-" ? -1n : 1n;
  if (sign < 0n && !allowNegative) {
    throw new Error("Monetary amount cannot be negative.");
  }

  const intPart = m[2].replace(/^0+(?=\d)/, "");
  const fracRaw = m[3] ?? "";
  if (intPart.length > MAX_INT_DIGITS) {
    throw new Error("Monetary amount exceeds NUMERIC(18,4) precision limit.");
  }
  if (fracRaw.length > maxFrac) {
    const trailing = fracRaw.slice(maxFrac);
    if (!/^0*$/.test(trailing)) {
      throw new Error(`Monetary amount supports at most ${maxFrac} decimal places.`);
    }
  }
  const fracPadded = fracRaw.slice(0, DECIMAL_SCALE).padEnd(DECIMAL_SCALE, "0");
  return sign * (BigInt(intPart) * SCALE_FACTOR + BigInt(fracPadded));
}

/**
 * Format scaled BigInt back to a canonical decimal string suitable for PostgreSQL NUMERIC(18,4).
 * Trims redundant trailing zeros past 2 decimal places when trimTrailingZeros is true.
 */
export function scaledBigIntToDecimal(value: bigint, opts: { fixedScale?: number } = {}): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const intPart = abs / SCALE_FACTOR;
  const fracPart = (abs % SCALE_FACTOR).toString().padStart(DECIMAL_SCALE, "0");

  let fracOut: string;
  if (opts.fixedScale !== undefined) {
    fracOut = fracPart.slice(0, opts.fixedScale);
  } else {
    // Keep exact fractional precision (trim trailing zeros down to 2 digits if non-zero, or 0 digits if whole)
    const trimmed = fracPart.replace(/0+$/, "");
    if (trimmed.length === 0) {
      fracOut = "00";
    } else if (trimmed.length === 1) {
      fracOut = trimmed + "0";
    } else {
      fracOut = trimmed;
    }
  }

  const prefix = negative && (intPart > 0n || fracPart !== "0000") ? "-" : "";
  return fracOut.length > 0 ? `${prefix}${intPart.toString()}.${fracOut}` : `${prefix}${intPart.toString()}`;
}

export function normalizeDecimalMoney(
  input: string | number,
  opts: { allowNegative?: boolean; maxFractionDigits?: number; fixedScale?: number } = {},
): string {
  const scaled = decimalToScaledBigInt(input, opts);
  return scaledBigIntToDecimal(scaled, { fixedScale: opts.fixedScale });
}

export function parseOptionalDecimalMoney(
  input: unknown,
  opts: { maxFractionDigits?: number; fixedScale?: number } = {},
): string | null {
  if (input === null || input === undefined || input === "") return null;
  if (typeof input !== "string" && typeof input !== "number") {
    throw new Error("Monetary amount must be a decimal string or number.");
  }
  return normalizeDecimalMoney(input, opts);
}

export function sumDecimalStrings(values: Array<string | number | null | undefined>): string {
  let total = 0n;
  for (const v of values) {
    if (v === null || v === undefined || v === "") continue;
    total += decimalToScaledBigInt(v, { allowNegative: true });
  }
  return scaledBigIntToDecimal(total);
}

export function compareDecimalStrings(a: string | number, b: string | number): -1 | 0 | 1 {
  const sa = decimalToScaledBigInt(a, { allowNegative: true });
  const sb = decimalToScaledBigInt(b, { allowNegative: true });
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}


/**
 * Refuse a newly entered amount that is finer than its currency allows, such as
 * yen with decimals. Nothing is rounded. Withdrawn codes keep the column scale.
 */
export function currencyScaleError(amount: string | null | undefined, currency: string): string | null {
  const allowed = (minorUnits as Record<string, number | undefined>)[currency.toUpperCase()];
  if (amount == null || allowed === undefined) return null;
  const used = (amount.split(".")[1] ?? "").replace(/0+$/, "").length;
  if (used <= allowed) return null;
  return allowed === 0
    ? `${currency} amounts have no decimal places.`
    : `${currency} amounts have at most ${allowed} decimal places.`;
}
export function requireCurrencyScale(amount: string | null | undefined, currency: string): void {
  const message = currencyScaleError(amount, currency);
  if (message) throw Object.assign(new Error(message), { statusCode: 400, status: 400, code: "CURRENCY_PRECISION" });
}

/**
 * An amount and its currency are one value. A new currency needs the figure in
 * that currency (or none), and the same figure only when the person says so.
 */
export function requireRestatedAmount(recorded: string | null | undefined, given: string | null | undefined, confirmed: unknown): void {
  if (recorded == null) return;
  const refuse = (code: string, message: string) => Object.assign(new Error(message), { statusCode: 400, status: 400, code });
  if (given === undefined) throw refuse("AMOUNT_REQUIRED", "Enter the amount in the new currency, or clear it.");
  if (given !== null && confirmed !== true && normalizeDecimalMoney(given) === normalizeDecimalMoney(recorded))
    throw refuse("AMOUNTS_NOT_CONFIRMED", "The currency changes but the amount does not. Enter the amount in the new currency, clear it, or confirm that the same figure applies.");
}
