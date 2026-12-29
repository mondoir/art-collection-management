import type { DecimalLocaleOption } from "./migration-mapper";
import { ALL_ISO_4217_CODES, AMBIGUOUS_CELL_SYMBOLS, CURRENCY_SYMBOL_TO_CODES, escapeRegExp, KNOWN_SYMBOL_SET } from "./import-currency";
import { parseCurrencyCodeOrNull } from "./money";

/**
 * Strict locale-aware decimal/currency parser (R6-02 & R13-03).
 * Accepts amounts denominated in the institution's configured base currency (no FX conversion).
 * Rejects any mismatched currency code/symbol, bare currency labels, hex/non-decimal ('0x10'),
 * and ambiguous European decimals ('1.234,56', '1,23') unless decimalLocale === 'eu'.
 */
export function parseNumericAmount(
  raw: string | undefined,
  opts?: {
    decimalLocale?: DecimalLocaleOption;
    allowAedPrefix?: boolean;
    baseCurrencyCode?: string;
    headerExplicitCurrency?: string | null;
  },
): { value: number | null; error?: string } {
  if (!raw || !raw.trim()) return { value: null };
  const s = raw.trim();
  const locale = opts?.decimalLocale ?? "standard";
  const allowCurrencyPrefix = opts?.allowAedPrefix ?? true;
  const baseCurrency = parseCurrencyCodeOrNull(opts?.baseCurrencyCode ?? "AED");
  if (!baseCurrency) return {value: null, error: "Unsupported currency."};
  const headerExplicit = opts?.headerExplicitCurrency?.trim().toUpperCase() || null;

  // R16-03: Reject any unrecognized Unicode currency symbol (\p{Sc}, e.g. ₦, ₱, ฿) in a cell
  const unknownCellSymbols = Array.from(s.matchAll(/\p{Sc}/gu))
    .map((m) => m[0])
    .filter((sym) => !KNOWN_SYMBOL_SET.has(sym));
  if (unknownCellSymbols.length > 0) {
    return {
      value: null,
      error: `Unsupported currency symbol '${unknownCellSymbols[0]}' in '${s}': this institution's base currency is ${baseCurrency}. Enter amounts in ${baseCurrency} before importing.`,
    };
  }

  // Reject any explicit ISO currency code that does not match the institution's base currency
  const codes = s.toUpperCase().match(/\b[A-Z]{3}\b/g) ?? [];
  if (codes.some(c => ALL_ISO_4217_CODES.has(c) && (!allowCurrencyPrefix || c !== baseCurrency))) {
    return {
      value: null,
      error: allowCurrencyPrefix
        ? `Currency mismatch in '${s}': this institution's base currency is ${baseCurrency}. Enter amounts in ${baseCurrency} before importing.`
        : `Currency marker is not permitted in plain numeric field '${s}'.`,
    };
  }

  // Reject any currency symbol that does not belong to the institution's base currency,
  // AND reject shared/ambiguous symbols ($, £, ¥) unless the column header explicitly disambiguated baseCurrency (R16-03)
  const hasExplicitBaseCodeInCell = new RegExp(`\\b${escapeRegExp(baseCurrency)}\\b`, "i").test(s);
  for (const [sym, codes] of Object.entries(CURRENCY_SYMBOL_TO_CODES)) {
    if (s.includes(sym)) {
      if (!allowCurrencyPrefix || !codes.includes(baseCurrency)) {
        return {
          value: null,
          error: allowCurrencyPrefix
            ? `Currency mismatch in '${s}': this institution's base currency is ${baseCurrency}. Enter amounts in ${baseCurrency} before importing.`
            : `Currency symbol '${sym}' is not permitted in plain numeric field '${s}'.`,
        };
      }
      if (AMBIGUOUS_CELL_SYMBOLS.has(sym) && headerExplicit !== baseCurrency && !hasExplicitBaseCodeInCell) {
        return {
          value: null,
          error: `Ambiguous currency symbol '${sym}' in '${s}': '${sym}' is shared across multiple currencies (${codes.join(", ")}). Use the explicit ISO code '${baseCurrency}' in the column header or cell value before importing.`,
        };
      }
    }
  }

  let cleaned = s;
  if (allowCurrencyPrefix) {
    const codeReStart = new RegExp(`^\\s*${escapeRegExp(baseCurrency)}\\s+`, "i");
    const codeReEnd = new RegExp(`\\s+${escapeRegExp(baseCurrency)}\\s*$`, "i");
    const codeReOnly = new RegExp(`^${escapeRegExp(baseCurrency)}$`, "i");
    cleaned = cleaned.replace(codeReStart, "").replace(codeReEnd, "").trim();
    for (const [sym, codes] of Object.entries(CURRENCY_SYMBOL_TO_CODES)) {
      if (codes.includes(baseCurrency)) {
        const symReStart = new RegExp(`^\\s*${escapeRegExp(sym)}\\s*`);
        const symReEnd = new RegExp(`\\s*${escapeRegExp(sym)}\\s*$`);
        cleaned = cleaned.replace(symReStart, "").replace(symReEnd, "").trim();
      }
    }
    if (codeReOnly.test(cleaned) || cleaned.length === 0) {
      return { value: null, error: `Invalid numeric value '${s}' (missing digits).` };
    }
  }

  // Reject hex, binary, octal, or scientific notation
  if (/^0[xXbBoO]/.test(cleaned) || /[eE]/.test(cleaned)) {
    return { value: null, error: `Non-decimal numeric format '${s}' is not permitted.` };
  }

  if (locale === "eu") {
    // European: optional '.' thousands groups, optional ',' decimal
    if (!/^-?\d{1,3}(\.\d{3})*(,\d+)?$/.test(cleaned) && !/^-?\d+(,\d+)?$/.test(cleaned)) {
      return { value: null, error: `Invalid EU-locale decimal value '${s}'.` };
    }
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else {
    // Detect European decimal patterns like '1.234,56' or '1,23' and reject loudly instead of misreading
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned) || /^\d+,\d{1,2}$/.test(cleaned)) {
      return {
        value: null,
        error: `Ambiguous European decimal format '${s}'. Use '.' as decimal separator or select EU decimal locale.`,
      };
    }
    // Standard: optional ',' thousands groups (3 digits each), optional '.' decimal
    if (!/^-?\d{1,3}(,\d{3})*(\.\d+)?$/.test(cleaned) && !/^-?\d+(\.\d+)?$/.test(cleaned)) {
      return { value: null, error: `Invalid numeric value '${s}'.` };
    }
    cleaned = cleaned.replace(/,/g, "");
  }

  const n = Number(cleaned);
  if (!Number.isFinite(n)) {
    return { value: null, error: `Invalid numeric value '${s}'.` };
  }
  return { value: n };
}

/**
 * MCM-072-10: Parse a monetary spreadsheet cell directly into a canonical decimal string
 * WITHOUT passing through IEEE-754 JavaScript Number (preserving full NUMERIC(18,4) precision).
 */
export function parseExactDecimalAmount(
  raw: string,
  opts?: { decimalLocale?: "standard" | "eu"; baseCurrencyCode?: string; allowCurrencyPrefix?: boolean; headerExplicitCurrency?: string | null },
): { value: string | null; error?: string } {
  const s = raw.trim();
  if (!s) return { value: null };
  const locale = opts?.decimalLocale ?? "standard";
  const allowCurrencyPrefix = opts?.allowCurrencyPrefix ?? true;
  const baseCurrency = parseCurrencyCodeOrNull(opts?.baseCurrencyCode ?? "AED");
  if (!baseCurrency) return {value: null, error: "Unsupported currency."};
  const headerExplicitCurrency = opts?.headerExplicitCurrency?.trim().toUpperCase() || null;

  let cleaned = s.replace(/[\u00A0\s]+/g, " ").trim();
  if (allowCurrencyPrefix) {
    const codeReStart = new RegExp(`^\\s*${escapeRegExp(baseCurrency)}\\s+`, "i");
    const codeReEnd = new RegExp(`\\s+${escapeRegExp(baseCurrency)}\\s*$`, "i");
    const codeReOnly = new RegExp(`^${escapeRegExp(baseCurrency)}$`, "i");
    cleaned = cleaned.replace(codeReStart, "").replace(codeReEnd, "").trim();
    for (const [sym, codes] of Object.entries(CURRENCY_SYMBOL_TO_CODES)) {
      if (cleaned.includes(sym)) {
        if (!codes.includes(baseCurrency)) {
          return { value: null, error: `Currency symbol '${sym}' in '${s}' does not match expected currency '${baseCurrency}'.` };
        }
        if (codes.length > 1 && headerExplicitCurrency !== baseCurrency) {
          return {
            value: null,
            error: `Ambiguous currency symbol '${sym}' in '${s}': '${sym}' is shared across multiple currencies (${codes.join(", ")}). Use the explicit ISO code '${baseCurrency}'.`,
          };
        }
        const symReStart = new RegExp(`^\\s*${escapeRegExp(sym)}\\s*`);
        const symReEnd = new RegExp(`\\s*${escapeRegExp(sym)}\\s*$`);
        cleaned = cleaned.replace(symReStart, "").replace(symReEnd, "").trim();
      }
    }
    cleaned = cleaned.trim();
    if (codeReOnly.test(cleaned) || !cleaned || cleaned === "-" || cleaned === "+") {
      return { value: null, error: `Invalid numeric value '${s}' (missing digits).` };
    }
  } else {
    cleaned = cleaned.trim();
  }

  // MCM-073-08: Reject malformed internal whitespace inside digits (e.g. "12 34")
  if (/\s/.test(cleaned)) {
    return { value: null, error: `Invalid numeric value '${s}' (unexpected internal whitespace).` };
  }

  if (/^0[xXbBoO]/.test(cleaned) || /[eE]/.test(cleaned)) {
    return { value: null, error: `Non-decimal numeric format '${s}' is not permitted.` };
  }

  if (locale === "eu") {
    if (!/^-?\d{1,3}(\.\d{3})*(,\d+)?$/.test(cleaned) && !/^-?\d+(,\d+)?$/.test(cleaned)) {
      return { value: null, error: `Invalid EU-locale decimal value '${s}'.` };
    }
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else {
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned) || /^\d+,\d{1,2}$/.test(cleaned)) {
      return {
        value: null,
        error: `Ambiguous European decimal format '${s}'. Use '.' as decimal separator or select EU decimal locale.`,
      };
    }
    if (!/^-?\d{1,3}(,\d{3})*(\.\d+)?$/.test(cleaned) && !/^-?\d+(\.\d+)?$/.test(cleaned)) {
      return { value: null, error: `Invalid numeric value '${s}'.` };
    }
    cleaned = cleaned.replace(/,/g, "");
  }

  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!m) return { value: null, error: `Invalid decimal monetary value '${s}'.` };
  if (m[1] === "-") return { value: null, error: `Monetary value '${s}' cannot be negative.` };
  const intPart = m[2]!.replace(/^0+(?=\d)/, "");
  const fracPart = m[3] ?? "";
  if (intPart.length > 14) {
    return { value: null, error: `Monetary value '${s}' exceeds NUMERIC(18,4) precision limit.` };
  }
  if (fracPart.length > 4 && !/^0*$/.test(fracPart.slice(4))) {
    return { value: null, error: `Monetary value '${s}' supports at most 4 decimal places.` };
  }
  const normalizedFrac = fracPart.slice(0, 4).replace(/0+$/, "");
  return { value: normalizedFrac ? `${intPart}.${normalizedFrac}` : intPart };
}
