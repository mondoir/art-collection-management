import { activeCodes, historicCodes, unpricedCodes } from "../../../../lib/currency-catalogue.mjs";
import { parseCurrencyCodeOrNull } from "./money";

const inactive = new Set([...historicCodes, ...unpricedCodes]);
export const ALL_ISO_4217_CODES = new Set([...activeCodes, ...inactive]);

export const CURRENCY_SYMBOL_TO_CODES: Record<string, string[]> = {
  "\u20C3": ["AED"],
  "€": ["EUR"],
  "$": ["USD", "CAD", "AUD", "SGD", "HKD", "NZD", "MXN"],
  "£": ["GBP", "EGP", "LBP"],
  "¥": ["JPY", "CNY"],
  "₹": ["INR"],
  "₩": ["KRW"],
  "₽": ["RUB"],
  "₺": ["TRY"],
  "₪": ["ILS"],
};

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface HeaderCurrencyInspection {
  status: "neutral" | "explicit" | "ambiguous" | "conflicting" | "unsupported";
  currency: string | null;
  allowedCurrencies: string[];
  matchedTokens: string[];
}

const SYMBOL_CURRENCY_MAP: Array<{ symbol: string; currencies: string[]; ambiguous: boolean }> = [
  { symbol: "\u20C3", currencies: ["AED"], ambiguous: false },
  { symbol: "€", currencies: ["EUR"], ambiguous: false },
  { symbol: "£", currencies: ["GBP", "EGP", "LBP"], ambiguous: true },
  { symbol: "₹", currencies: ["INR"], ambiguous: false },
  { symbol: "₩", currencies: ["KRW"], ambiguous: false },
  { symbol: "₽", currencies: ["RUB"], ambiguous: false },
  { symbol: "₺", currencies: ["TRY"], ambiguous: false },
  { symbol: "₪", currencies: ["ILS"], ambiguous: false },
  { symbol: "$", currencies: ["USD", "CAD", "AUD", "NZD", "SGD", "HKD", "MXN"], ambiguous: true },
  { symbol: "¥", currencies: ["JPY", "CNY"], ambiguous: true },
];

export const KNOWN_SYMBOL_SET = new Set(SYMBOL_CURRENCY_MAP.map((e) => e.symbol));
export const AMBIGUOUS_CELL_SYMBOLS = new Set(SYMBOL_CURRENCY_MAP.filter((e) => e.ambiguous).map((e) => e.symbol));

const HEADER_ENGLISH_STOPWORDS = new Set([
  "VAL", "AMT", "NET", "TAX", "VAT", "EST", "AVG", "MIN", "MAX", "SUM", "TOT",
  "NEW", "OLD", "LOW", "INS", "APP", "FEE", "PER", "THE", "AND", "FOR", "ALL",
  "NUM", "QTY", "REF", "BOX", "ROW", "COL", "ART", "OBJ", "CAT", "INV", "DOC",
]);

const NAMED_CURRENCY_PHRASES: Array<{ re: RegExp; currency: string | null; ambiguous: boolean; label: string }> = [
  { re: /\b(?:u\.?\s*s\.?\s*dollars?|us\s+dollars?|united\s+states\s+dollars?)\b/i, currency: "USD", ambiguous: false, label: "US dollars" },
  { re: /\b(?:canadian\s+dollars?)\b/i, currency: "CAD", ambiguous: false, label: "Canadian dollars" },
  { re: /\b(?:australian\s+dollars?)\b/i, currency: "AUD", ambiguous: false, label: "Australian dollars" },
  { re: /\b(?:singapore\s+dollars?)\b/i, currency: "SGD", ambiguous: false, label: "Singapore dollars" },
  { re: /\b(?:hong\s+kong\s+dollars?)\b/i, currency: "HKD", ambiguous: false, label: "Hong Kong dollars" },
  { re: /\b(?:new\s+zealand\s+dollars?)\b/i, currency: "NZD", ambiguous: false, label: "New Zealand dollars" },
  { re: /\b(?:uae\s+dirhams?|emirati\s+dirhams?|united\s+arab\s+emirates\s+dirhams?)\b/i, currency: "AED", ambiguous: false, label: "UAE dirhams" },
  { re: /\b(?:moroccan\s+dirhams?)\b/i, currency: "MAD", ambiguous: false, label: "Moroccan dirhams" },
  { re: /\b(?:euros?)\b/i, currency: "EUR", ambiguous: false, label: "euros" },
  { re: /\b(?:british\s+pounds?|pounds?\s+sterling|sterling)\b/i, currency: "GBP", ambiguous: false, label: "GBP sterling" },
  { re: /\b(?:egyptian\s+pounds?)\b/i, currency: "EGP", ambiguous: false, label: "Egyptian pounds" },
  { re: /\b(?:swiss\s+francs?)\b/i, currency: "CHF", ambiguous: false, label: "Swiss francs" },
  { re: /\b(?:japanese\s+yen)\b/i, currency: "JPY", ambiguous: false, label: "Japanese yen" },
  { re: /\b(?:chinese\s+yuan|renminbi)\b/i, currency: "CNY", ambiguous: false, label: "Chinese yuan" },
  { re: /\b(?:indian\s+rupees?)\b/i, currency: "INR", ambiguous: false, label: "Indian rupees" },
  { re: /\b(?:saudi\s+riyals?)\b/i, currency: "SAR", ambiguous: false, label: "Saudi riyals" },
  { re: /\b(?:qatari\s+riyals?)\b/i, currency: "QAR", ambiguous: false, label: "Qatari riyals" },
  { re: /\b(?:dollars?|pounds?|dirhams?|francs?|pesos?|kronor|kroner|rupees?|riyals?|yen)\b/i, currency: null, ambiguous: true, label: "ambiguous currency name" },
];

/**
 * Structured inspection of a spreadsheet financial column header (R15-02, R17-03).
 * Distinguishes neutral headers, single explicit ISO-4217 codes, multi-country symbols (£),
 * ambiguous symbols ($ / ¥), conflicting multi-currency markers (USD / EUR),
 * mixed known/unknown bracket qualifiers (USD / XYZ), spaced unknown codes ( xyz ),
 * and named currency phrases (US dollars).
 */
export function inspectHeaderCurrency(headerName: string | undefined): HeaderCurrencyInspection {
  if (!headerName || !headerName.trim()) {
    return { status: "neutral", currency: null, allowedCurrencies: [], matchedTokens: [] };
  }
  const raw = headerName.trim();
  const matchedCodes = new Set<string>();
  const matchedTokens: string[] = [];

  // 0. R17-03 & R18-03: Collect named currency phrases first (so "Amount (UAE dirhams)" is recognized cleanly),
  // then inspect any remaining parenthesized/bracketed qualifier tokens for unknown 3-letter codes (e.g. "USD / XYZ.").
  let sawAmbiguousName = false;
  let maskedForNames = raw;
  for (const phrase of NAMED_CURRENCY_PHRASES) {
    if (phrase.re.test(maskedForNames)) {
      maskedForNames = maskedForNames.replace(phrase.re, " ");
      if (phrase.currency) {
        matchedCodes.add(phrase.currency);
        matchedTokens.push(phrase.label);
      } else if (phrase.ambiguous) {
        sawAmbiguousName = true;
        matchedTokens.push(phrase.label);
      }
    }
  }

  const unknownBracketTokens: string[] = [];
  for (const bm of maskedForNames.matchAll(/[([]([^)\]]+)[)\]]/g)) {
    const inner = (bm[1] ?? "").trim();
    if (!inner) continue;
    const parts = inner
      .split(/[\s/,;|]+/)
      .map((p) => p.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "").trim())
      .filter(Boolean);
    for (const part of parts) {
      if (/^[A-Za-z]{3}$/.test(part)) {
        const up = part.toUpperCase();
        if (!HEADER_ENGLISH_STOPWORDS.has(up) && !ALL_ISO_4217_CODES.has(up)) {
          unknownBracketTokens.push(part);
        }
      }
    }
  }
  if (unknownBracketTokens.length > 0) {
    return { status: "unsupported", currency: null, allowedCurrencies: [], matchedTokens: unknownBracketTokens };
  }

  // 1. Collect all ISO-4217 3-letter codes appearing as standalone tokens
  const tokenMatches = maskedForNames.matchAll(/(?:^|[^A-Za-z])([A-Za-z]{3})(?=$|[^A-Za-z])/g);
  for (const m of tokenMatches) {
    const tok = m[1]!.toUpperCase();
    if (inactive.has(tok)) return {status: "unsupported", currency: null, allowedCurrencies: [], matchedTokens: [tok]};
    if (HEADER_ENGLISH_STOPWORDS.has(tok) && m[1] !== tok) continue;
    if (ALL_ISO_4217_CODES.has(tok)) {
      matchedCodes.add(tok);
      matchedTokens.push(tok);
    }
  }

  // 2. Collect currency symbols (both known and any unrecognized Unicode currency symbol \p{Sc}, e.g. ₦)
  const matchedSymbols: Array<{ symbol: string; currencies: string[]; ambiguous: boolean }> = [];
  for (const entry of SYMBOL_CURRENCY_MAP) {
    if (raw.includes(entry.symbol)) {
      matchedSymbols.push(entry);
      matchedTokens.push(entry.symbol);
    }
  }
  const unknownUnicodeSymbols = Array.from(raw.matchAll(/\p{Sc}/gu))
    .map((m) => m[0])
    .filter((sym) => !KNOWN_SYMBOL_SET.has(sym));
  if (unknownUnicodeSymbols.length > 0) {
    return {
      status: "unsupported",
      currency: null,
      allowedCurrencies: [],
      matchedTokens: [...matchedTokens, ...unknownUnicodeSymbols],
    };
  }

  // 3. Multiple distinct ISO codes OR explicit code paired with an ambiguous currency name (e.g. "Amount (USD / pounds)") => conflicting
  if (matchedCodes.size > 1 || (matchedCodes.size >= 1 && sawAmbiguousName)) {
    return { status: "conflicting", currency: null, allowedCurrencies: [], matchedTokens };
  }

  // 4. Single explicit ISO code — check if paired with an incompatible symbol
  if (matchedCodes.size === 1) {
    const code = Array.from(matchedCodes)[0]!;
    for (const sym of matchedSymbols) {
      if (!sym.currencies.includes(code)) {
        return { status: "conflicting", currency: null, allowedCurrencies: [], matchedTokens };
      }
    }
    return { status: "explicit", currency: code, allowedCurrencies: [code], matchedTokens };
  }

  if (sawAmbiguousName) {
    return { status: "ambiguous", currency: null, allowedCurrencies: [], matchedTokens };
  }

  // 5. Symbols only
  if (matchedSymbols.length > 1) {
    return { status: "conflicting", currency: null, allowedCurrencies: [], matchedTokens };
  }
  if (matchedSymbols.length === 1) {
    const sym = matchedSymbols[0]!;
    if (sym.ambiguous) {
      return { status: "ambiguous", currency: null, allowedCurrencies: sym.currencies, matchedTokens };
    }
    return {
      status: "explicit",
      currency: sym.currencies[0]!,
      allowedCurrencies: sym.currencies,
      matchedTokens,
    };
  }

  return { status: "neutral", currency: null, allowedCurrencies: [], matchedTokens: [] };
}

/**
 * Validates a mapped financial column header against the institution's base currency.
 * Returns null if compatible or neutral, or an explicit blocking error message otherwise.
 */
export function validateHeaderCurrencyAgainstBase(
  headerName: string | undefined,
  baseCurrency: string,
  fieldLabel: string,
): string | null {
  const base = baseCurrency.trim().toUpperCase();
  const info = inspectHeaderCurrency(headerName);
  if (info.status === "neutral") return null;
  if (info.status === "conflicting") {
    return `${fieldLabel} (${base}): Column header '${headerName}' declares conflicting currency markers (${info.matchedTokens.join(", ")}). Use a single ${base} column header before importing.`;
  }
  if (info.status === "ambiguous") {
    return `${fieldLabel} (${base}): Column header '${headerName}' uses an ambiguous currency symbol (${info.matchedTokens.join(", ")}). Specify the explicit ISO-4217 code (${base}) in the column header before importing.`;
  }
  if (info.status === "unsupported") {
    return `${fieldLabel} (${base}): Column header '${headerName}' contains an unrecognized currency code (${info.matchedTokens.join(", ")}). Use ${base} before importing.`;
  }
  if (!info.allowedCurrencies.includes(base)) {
    return `${fieldLabel} (${base}): Column header '${headerName}' specifies ${info.currency}, which conflicts with this institution's base currency ${base}. Convert amounts to ${base} and update the column header before importing.`;
  }
  return null;
}

/**
 * Detects an explicit ISO-4217 currency code or unambiguous symbol declared in a spreadsheet column header
 * (e.g. "Amount (USD)", "Valuation_EUR", "Price (£)"). Returns null if neutral/ambiguous/conflicting.
 */
export function detectHeaderCurrency(headerName: string | undefined): string | null {
  const info = inspectHeaderCurrency(headerName);
  return info.status === "explicit" ? info.currency : null;
}

const NON_CURRENCY_HEADER_ACRONYMS = new Set([
  "VAT", "TAX", "QTY", "REF", "NUM", "MAX", "MIN", "AVG", "EST", "NET", "INV", "SKU", "ID", "URL", "PDF", "CSV", "IMG", "DIM", "CMS", "KGS", "LBS",
  "AND", "THE", "FOR", "ALL", "PER", "SUM", "VAL", "AMT", "INS", "ORG", "ART", "NEW", "OLD", "YES", "NOT", "INC", "EXC", "FEE", "DUE", "END", "DAY",
]);

export type StructuredHeaderCurrency =
  | { state: "neutral"; currency: null }
  | { state: "valid"; currency: string }
  | { state: "ambiguous"; currency: null; symbol: string; codes: string[] }
  | { state: "conflicting"; currency: null; codes: string[]; detail?: string }
  | { state: "unsupported"; currency: null; raw: string };

/**
 * MCM-074-04 & MCM-075-03: Full-header currency inspection using the unified ISO 4217 registry.
 * Collects ALL currency evidence from BOTH bracketed segments AND outside-bracket tokens AND currency symbols
 * before resolving, normalizing case, reconciling symbol-to-code compatibility, and rejecting any conflict
 * (e.g. "Amount USD (EUR)", "Amount (USD) EUR", "Amount $ (EUR)") or unsupported explicit code (e.g. "(XYZ)").
 */
export function inspectStructuredHeaderCurrency(headerLabel?: string): StructuredHeaderCurrency {
  const header = (headerLabel ?? "").trim();
  if (!header) return { state: "neutral", currency: null };

  const validCodes = new Set<string>();
  const unsupportedCodes: string[] = [];
  const ambiguousSymbols: Array<{ symbol: string; codes: string[] }> = [];

  // 1. Scan ALL bracketed segments (case-insensitive for explicit 3-letter codes inside (...) or [...])
  const bracketMatches = Array.from(header.matchAll(/[\(\[]([^\)\]]+)[\)\]]/g));
  for (const m of bracketMatches) {
    const inner = m[1] ?? "";
    const tokens = inner.split(/[^A-Za-z]+/).filter(Boolean);
    for (const tok of tokens) {
      if (tok.length === 3) {
        const upper = tok.toUpperCase();
        const parsed = parseCurrencyCodeOrNull(upper);
        if (parsed) {
          validCodes.add(parsed);
        } else if (!NON_CURRENCY_HEADER_ACRONYMS.has(upper)) {
          unsupportedCodes.push(upper);
        }
      }
    }
  }

  // 2. ALWAYS scan outside-bracket tokens too (never short-circuit when brackets matched!)
  // Handles mixed-format headers like "Amount USD (EUR)", "Amount (USD) EUR", "Valuation eur", etc.
  const outsideBrackets = header.replace(/[\(\[][^\)\]]*[\)\]]/g, " ");
  const outsideTokens = outsideBrackets.split(/[^A-Za-z]+/).filter(Boolean);
  for (const tok of outsideTokens) {
    if (tok.length === 3) {
      const upper = tok.toUpperCase();
      if (inactive.has(upper)) unsupportedCodes.push(upper);
      if (NON_CURRENCY_HEADER_ACRONYMS.has(upper) && tok !== upper) continue;
      // Outside brackets: accept uppercase ISO codes (USD, EUR, JOD) OR explicit lowercase/mixed ISO codes
      // that appear as standalone currency tokens (e.g. "Valuation eur", "Amount usd") when valid ISO 4217
      // and not common English words.
      const parsed = parseCurrencyCodeOrNull(upper);
      if (parsed && (tok === upper || !["TRY", "ALL", "TOP", "PEN", "CUP", "GEL", "SOS", "BOB", "BTN", "CDF", "ERN", "MAD", "MZN", "NAD", "PAB", "RON", "STD", "TJS"].includes(upper))) {
        validCodes.add(parsed);
      }
    }
  }

  // 3. Scan ALL currency symbols across the ENTIRE header (both inside and outside brackets)
  for (const [sym, codes] of Object.entries(CURRENCY_SYMBOL_TO_CODES)) {
    if (!header.includes(sym)) continue;
    // Skip word-like short ASCII symbols if they are part of a larger word (e.g. "kr" inside "Artwork")
    if (/^[A-Za-z]+$/.test(sym)) {
      const wordRe = new RegExp(`(^|[^A-Za-z])${sym}($|[^A-Za-z])`, "i");
      if (!wordRe.test(header)) continue;
    }
    if (codes.length === 1) {
      validCodes.add(codes[0]!);
    } else if (codes.length > 1) {
      ambiguousSymbols.push({ symbol: sym, codes });
    }
  }

  // 4. Reconcile ALL collected evidence
  if (validCodes.size > 1) {
    return { state: "conflicting", currency: null, codes: Array.from(validCodes).sort() };
  }
  if (unsupportedCodes.length > 0) {
    return { state: "unsupported", currency: null, raw: unsupportedCodes[0]! };
  }
  if (validCodes.size === 1) {
    const code = Array.from(validCodes)[0]!;
    // Check compatibility against every ambiguous symbol present in the header (e.g. "Amount $ (EUR)" conflicts!)
    for (const amb of ambiguousSymbols) {
      if (!amb.codes.includes(code)) {
        return {
          state: "conflicting",
          currency: null,
          codes: [code, ...amb.codes],
          detail: `symbol '${amb.symbol}' conflicts with ISO code ${code}`,
        };
      }
    }
    return { state: "valid", currency: code };
  }

  if (ambiguousSymbols.length > 1) {
    // Check if multiple ambiguous symbols have an empty intersection
    const allCodes = Array.from(new Set(ambiguousSymbols.flatMap((a) => a.codes))).sort();
    return { state: "conflicting", currency: null, codes: allCodes };
  }
  if (ambiguousSymbols.length === 1) {
    return { state: "ambiguous", currency: null, symbol: ambiguousSymbols[0]!.symbol, codes: ambiguousSymbols[0]!.codes };
  }

  return { state: "neutral", currency: null };
}

/**
 * MCM-073-08, MCM-074-04 & MCM-075-03: Single authoritative currency resolver for spreadsheet imports
 * (reused across preview and commit). Reconciles full header evidence + row currency and fails closed
 * on conflicting headers, unsupported explicit codes, or row currency incompatible with header symbol/code.
 */
export function resolveImportRowCurrency(opts: {
  rowCurrencyRaw: string;
  headerLabel?: string;
  baseCurrency: string;
  fieldLabel: string;
}): { currency: string; explicitCurrency: string | null; error?: string } {
  const base = parseCurrencyCodeOrNull(opts.baseCurrency);
  if (!base) return { currency: "", explicitCurrency: null, error: "A valid organisation currency is required." };
  const header = opts.headerLabel ?? "";
  const inspection = inspectStructuredHeaderCurrency(header);
  const rawRow = opts.rowCurrencyRaw.trim();

  if (inspection.state === "conflicting") {
    return {
      currency: base,
      explicitCurrency: null,
      error: `${opts.fieldLabel} column header '${header}' specifies conflicting currency indicators (${inspection.detail ?? inspection.codes.join(", ")}). Use one unambiguous ISO 4217 code or a neutral header with a Currency column.`,
    };
  }
  if (inspection.state === "unsupported") {
    return {
      currency: base,
      explicitCurrency: null,
      error: `${opts.fieldLabel} column header '${header}' contains unsupported currency code '${inspection.raw}'. Use a valid 3-letter ISO 4217 code.`,
    };
  }

  if (rawRow) {
    const parsedRow = parseCurrencyCodeOrNull(rawRow);
    if (!parsedRow) {
      return {
        currency: base,
        explicitCurrency: null,
        error: `${opts.fieldLabel} Currency '${rawRow}' is not a valid 3-letter ISO 4217 code.`,
      };
    }
    if (inspection.state === "valid" && inspection.currency !== parsedRow) {
      return {
        currency: parsedRow,
        explicitCurrency: parsedRow,
        error: `${opts.fieldLabel} column header currency (${inspection.currency}) conflicts with row currency (${parsedRow}).`,
      };
    }
    // MCM-075-03: When header carries an ambiguous symbol (e.g. "$"), row currency MUST be a valid member
    // of that symbol's ISO codes (e.g. USD/CAD/AUD ok, EUR rejected as conflicting!).
    if (inspection.state === "ambiguous" && !inspection.codes.includes(parsedRow)) {
      return {
        currency: parsedRow,
        explicitCurrency: parsedRow,
        error: `${opts.fieldLabel} column header symbol '${inspection.symbol}' (${inspection.codes.join(", ")}) conflicts with row currency (${parsedRow}).`,
      };
    }
    return { currency: parsedRow, explicitCurrency: parsedRow };
  }

  if (inspection.state === "ambiguous") {
    return {
      currency: base,
      explicitCurrency: null,
      error: `${opts.fieldLabel} column header '${header}' uses ambiguous symbol '${inspection.symbol}' (${inspection.codes.join(", ")}). Include an explicit 3-letter ISO currency code in the header or map a Currency column.`,
    };
  }

  if (inspection.state === "valid") {
    return { currency: inspection.currency, explicitCurrency: inspection.currency };
  }

  return { currency: base, explicitCurrency: null };
}
