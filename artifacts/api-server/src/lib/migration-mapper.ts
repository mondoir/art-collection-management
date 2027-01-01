import { activeCodes } from "../../../../lib/currency-catalogue.mjs";
import { parseCurrencyCodeOrNull } from "./money";

export type MigrationEntityType = "locations" | "artworks" | "valuations";
export type MigrationSourceSystem =
  | "mondoir_template"
  | "artlogic"
  | "artwork_archive"
  | "tms"
  | "filemaker"
  | "generic_spreadsheet";

export type DateOrderOption = "DMY" | "MDY";
export type DecimalLocaleOption = "standard" | "eu";

export const SUPPORTED_ISO_4217_CURRENCIES: ReadonlySet<string> = new Set(activeCodes);

export function validateSupportedCurrencyCode(raw: string): { valid: true; code: string } | { valid: false; error: string } {
  const normalized = parseCurrencyCodeOrNull(raw);
  if (!normalized) {
    return {
      valid: false,
      error: `Unsupported currency code "${raw.trim()}". Use a standard 3-letter ISO 4217 currency code (e.g. AED, USD, EUR, GBP, MAD, JPY).`,
    };
  }
  return { valid: true, code: normalized };
}

export interface MigrationFieldSpec {
  key: string;
  label: string;
  required: boolean;
  example: string;
  aliases: string[];
}

export const ENTITY_FIELDS: Record<MigrationEntityType, MigrationFieldSpec[]> = {
  locations: [
    { key: "code", label: "Location Code", required: true, example: "STORE-01", aliases: ["location code", "loc_code", "code", "site code", "vault code"] },
    { key: "name", label: "Location Name", required: true, example: "Climate store A", aliases: ["location name", "name", "location", "site name", "storage location"] },
    { key: "locationType", label: "Location Type", required: true, example: "storage_vault", aliases: ["location type", "location_type", "type", "category"] },
    { key: "building", label: "Building / Facility", required: true, example: "Main storage building", aliases: ["building", "facility", "site", "premises"] },
    { key: "floor", label: "Floor", required: false, example: "Ground", aliases: ["floor", "level"] },
    { key: "room", label: "Room / Bay", required: false, example: "Vault 1", aliases: ["room", "bay", "gallery"] },
    { key: "storageUnit", label: "Storage Unit / Rack", required: false, example: "Rack B-04", aliases: ["storage unit", "storage_unit", "rack", "shelf", "cabinet", "bin"] },
    { key: "temperatureTargetC", label: "Target Temp (C)", required: false, example: "20", aliases: ["target temp", "temperature", "temperature_target_c", "temp c"] },
    { key: "humidityTargetPct", label: "Target RH (%)", required: false, example: "50", aliases: ["target rh", "humidity", "humidity_target_pct", "rh %"] },
    { key: "securityTier", label: "Security Tier", required: false, example: "tier_3_standard", aliases: ["security tier", "security_tier", "security"] },
    { key: "notes", label: "Notes", required: false, example: "24/7 environmental monitoring", aliases: ["notes", "remarks", "description"] },
  ],
  artworks: [
    // R6-03: Only explicit accession headers map to accessionNumber; ObjectNumber/Inventory/Stock map to objectNumber
    { key: "accessionNumber", label: "Accession Number (Legal Title Only)", required: false, example: "2024.001", aliases: ["accession number", "accession_number", "accession no", "accession #"] },
    { key: "objectNumber", label: "Object / Inventory / Legacy Number", required: false, example: "OBJ-2024-001", aliases: ["object number", "object_number", "objectnumber", "object id", "inventory number", "inv no", "stock number", "legacy id", "catalogue number", "ref", "reference"] },
    { key: "title", label: "Title", required: true, example: "Untitled study", aliases: ["title", "object name", "artwork title", "work title", "name"] },
    { key: "artistMaker", label: "Artist / Maker", required: true, example: "Artist or maker name", aliases: ["artist", "artist/maker", "artist_maker", "maker", "creator", "author"] },
    { key: "classification", label: "Classification", required: true, example: "Painting", aliases: ["classification", "category", "object type", "department", "type"] },
    { key: "mediumMaterials", label: "Medium & Materials", required: true, example: "Oil on canvas", aliases: ["medium", "medium & materials", "medium_materials", "materials", "technique"] },
    { key: "creationDate", label: "Creation Date", required: false, example: "2019", aliases: ["creation date", "creation_date", "date", "year", "dated", "date created"] },
    { key: "productionPlace", label: "Production Place", required: false, example: "City, country", aliases: ["production place", "production_place", "origin", "place made", "country"] },
    { key: "periodCulture", label: "Period / Culture", required: false, example: "Art movement or cultural period", aliases: ["period", "culture", "period_culture", "movement"] },
    { key: "dimensions", label: "Dimensions", required: false, example: "120 x 150 cm", aliases: ["dimensions", "size", "measurements"] },
    { key: "weightKg", label: "Weight (kg)", required: false, example: "14.5", aliases: ["weight", "weight_kg", "weight kg"] },
    { key: "provenance", label: "Provenance", required: false, example: "Acquired directly from the artist", aliases: ["provenance", "history", "ownership history"] },
    { key: "creditLine", label: "Credit Line", required: false, example: "Permanent collection", aliases: ["credit line", "credit_line", "credit"] },
    { key: "acquisitionMethod", label: "Acquisition Method", required: false, example: "purchase", aliases: ["acquisition method", "acquisition_method", "how acquired"] },
    { key: "acquisitionDate", label: "Acquisition Date", required: false, example: "2024-03-15", aliases: ["acquisition date", "acquisition_date", "date acquired", "purchase date"] },
    { key: "acquisitionSource", label: "Acquisition Source", required: false, example: "Gallery or donor name", aliases: ["acquisition source", "acquisition_source", "vendor", "gallery", "donor", "source"] },
    { key: "status", label: "Status", required: false, example: "in_storage", aliases: ["status", "availability", "object status", "location status"] },
    { key: "conditionGrade", label: "Condition Grade", required: false, example: "good", aliases: ["condition", "condition grade", "condition_grade"] },
    { key: "locationCode", label: "Current Location (Code or Name)", required: false, example: "STORE-01", aliases: ["location", "current location", "location code", "location_code", "vault", "storage", "whereabouts"] },
    { key: "valuationAed", label: "Valuation Amount", required: false, example: "185000", aliases: ["valuation", "valuation (aed)", "valuation (usd)", "valuation (eur)", "valuation (gbp)", "valuation_aed", "value", "price", "insured value", "appraised value", "retail price"] },
    { key: "valuationCurrency", label: "Valuation Currency (ISO 4217)", required: false, example: "USD", aliases: ["valuation currency", "valuation_currency", "currency", "currency code", "currency_code", "iso currency"] },
    { key: "insurancePolicyRef", label: "Insurance Policy Ref", required: false, example: "POL-0001", aliases: ["insurance", "insurance policy", "insurance_policy_ref", "policy ref"] },
    { key: "briefDescription", label: "Brief Description", required: false, example: "Large abstract study in ochre and blue.", aliases: ["description", "brief description", "brief_description", "notes", "summary"] },
    { key: "rightsStatement", label: "Rights Statement", required: false, example: "Copyright Artist Estate - Institutional Archive Use", aliases: ["rights", "copyright", "rights statement", "rights_statement"] },
  ],
  valuations: [
    { key: "accessionNumber", label: "Artwork Accession / Object No.", required: true, example: "2024.001", aliases: ["accession number", "accession_number", "object number", "object_number", "artwork ref", "inventory number"] },
    { key: "valuationType", label: "Valuation Type", required: true, example: "insurance", aliases: ["valuation type", "valuation_type", "purpose", "type"] },
    { key: "amountAed", label: "Amount", required: true, example: "185000", aliases: ["amount", "amount (aed)", "amount (usd)", "amount (eur)", "amount (gbp)", "amount_aed", "value", "valuation", "appraisal amount"] },
    { key: "currency", label: "Currency (ISO 4217)", required: false, example: "USD", aliases: ["currency", "currency code", "currency_code", "iso currency", "valuation currency"] },
    { key: "valuerName", label: "Valuer / Appraiser Name", required: true, example: "Appraiser name", aliases: ["valuer", "valuer name", "valuer_name", "appraiser", "specialist"] },
    { key: "valuerOrganization", label: "Valuer Organization", required: false, example: "Independent appraisal practice", aliases: ["valuer organization", "valuer_organization", "organization", "firm", "company"] },
    { key: "valuationDate", label: "Valuation Date", required: true, example: "2026-01-15", aliases: ["valuation date", "valuation_date", "date", "appraisal date"] },
    { key: "renewalDueDate", label: "Renewal Due Date", required: false, example: "2029-01-15", aliases: ["renewal due date", "renewal_due_date", "renewal date", "next review"] },
    { key: "vatTreatment", label: "Tax Treatment", required: false, example: "Standard rate", aliases: ["vat", "vat treatment", "vat_treatment", "uae vat", "tax treatment"] },
    { key: "notes", label: "Notes", required: false, example: "Replacement valuation for all-risks transit and vault cover.", aliases: ["notes", "remarks", "methodology"] },
  ],
};

function normKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function suggestColumnMapping(
  entityType: MigrationEntityType,
  headers: string[],
): Record<string, string> {
  const fields = ENTITY_FIELDS[entityType];
  const mapping: Record<string, string> = {};
  const usedHeaders = new Set<string>();
  const targetSets = fields.map((f) => ({
    field: f,
    targets: new Set([normKey(f.key), normKey(f.label), ...f.aliases.map(normKey)]),
  }));

  for (const { field, targets } of targetSets) {
    const found = headers.find((h) => !usedHeaders.has(h) && targets.has(normKey(h)));
    if (found) {
      mapping[field.key] = found;
      usedHeaders.add(found);
    }
  }
  for (const { field, targets } of targetSets) {
    if (mapping[field.key]) continue;
    const found = headers.find((h) => {
      if (usedHeaders.has(h)) return false;
      const nh = normKey(h);
      return Array.from(targets).some((t) => t.length >= 4 && (nh.includes(t) || t.includes(nh)));
    });
    if (found) {
      mapping[field.key] = found;
      usedHeaders.add(found);
    }
  }
  return mapping;
}

/**
 * Strict full-string date normalizer supporting YYYY-MM-DD, DD/MM/YYYY, MM/DD/YYYY (via dateOrder),
 * and 1900/1904 Excel serial numbers. Rejects trailing garbage and impossible dates (R6-02).
 */
export function normalizeIsoDate(
  raw: string | undefined,
  opts?: { dateOrder?: DateOrderOption; dateSystem?: 1900 | 1904 },
): { value: string | null; warning?: string; error?: string } {
  if (!raw || !raw.trim()) return { value: null };
  const s = raw.trim();
  const dateOrder = opts?.dateOrder ?? "DMY";
  const dateSystem = opts?.dateSystem ?? 1900;

  // Excel serial number (e.g., 45366 -> 2024-03-15 under 1900 epoch)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial > 20000 && serial < 70000) {
      const epochMs = dateSystem === 1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
      const d = new Date(epochMs + serial * 86400000);
      const iso = d.toISOString().slice(0, 10);
      return { value: iso, warning: `Converted Excel ${dateSystem}-epoch date serial '${s}' to ${iso}` };
    }
  }

  let y: number, m: number, day: number;
  let normalizedNote: string | undefined;
  // Strict full-string anchored ISO match (rejects '2026-12-018' and '2026-12-18garbage')
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const slashMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);

  if (isoMatch) {
    y = Number(isoMatch[1]);
    m = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    y = Number(slashMatch[3]);
    if (p2 > 12 && p1 <= 12) {
      m = p1;
      day = p2;
    } else if (p1 > 12 && p2 <= 12) {
      day = p1;
      m = p2;
    } else if (dateOrder === "MDY") {
      m = p1;
      day = p2;
      normalizedNote = `Interpreted ambiguous date '${s}' using MDY convention as ${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    } else {
      day = p1;
      m = p2;
      normalizedNote = `Interpreted ambiguous date '${s}' using DMY convention as ${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  } else {
    return { value: null, error: `Unrecognized date '${s}'. Use strict YYYY-MM-DD or DD/MM/YYYY.` };
  }

  const check = new Date(Date.UTC(y, m - 1, day));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== day) {
    return { value: null, error: `Invalid calendar date '${s}'.` };
  }
  const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { value: iso, warning: normalizedNote };
}

export { inspectHeaderCurrency, validateHeaderCurrencyAgainstBase, detectHeaderCurrency, inspectStructuredHeaderCurrency, resolveImportRowCurrency, type HeaderCurrencyInspection, type StructuredHeaderCurrency } from "./import-currency";
export { parseExactDecimalAmount, parseNumericAmount } from "./import-decimal";

const LOCATION_TYPE_MAP: Record<string, string> = {
  vault: "storage_vault",
  storage: "storage_vault",
  store: "storage_vault",
  storeroom: "storage_vault",
  storage_vault: "storage_vault",
  gallery: "gallery",
  exhibition: "gallery",
  conservation: "conservation_lab",
  "conservation lab": "conservation_lab",
  conservation_lab: "conservation_lab",
  lab: "conservation_lab",
  office: "office",
  transit: "transit",
  "external loan": "external_loan",
  external_loan: "external_loan",
  external: "external_loan",
};

const ARTWORK_STATUS_MAP: Record<string, string> = {
  in_storage: "in_storage",
  "in storage": "in_storage",
  "in vault": "in_storage",
  vault: "in_storage",
  storage: "in_storage",
  available: "in_storage",
  on_display: "on_display",
  "on display": "on_display",
  "on view": "on_display",
  exhibited: "on_display",
  gallery: "on_display",
  on_loan_out: "on_loan_out",
  "on loan": "on_loan_out",
  "on loan out": "on_loan_out",
  loaned: "on_loan_out",
  on_loan_in: "on_loan_in",
  "loan in": "on_loan_in",
  borrowed: "on_loan_in",
  in_conservation: "in_conservation",
  conservation: "in_conservation",
  deaccessioned: "deaccessioned",
  disposed: "deaccessioned",
};

const CONDITION_MAP: Record<string, string> = {
  excellent: "excellent",
  good: "good",
  fair: "fair",
  poor: "poor",
  critical: "critical",
  stable: "good",
  damaged: "poor",
  unassessed: "unassessed",
  unknown: "unassessed",
};

const VALUATION_TYPE_MAP: Record<string, string> = {
  insurance: "insurance",
  replacement: "insurance",
  market: "market",
  fair_market: "market",
  "fair market": "market",
  probate: "probate",
  acquisition: "acquisition",
  purchase: "acquisition",
  loan_indemnity: "loan_indemnity",
  "loan indemnity": "loan_indemnity",
};

export function normalizeEnumStrict(
  raw: string | undefined,
  dict: Record<string, string>,
  blankDefault: string | null,
  fieldLabel: string,
): { value: string | null; warning?: string; error?: string } {
  if (!raw || !raw.trim()) {
    if (blankDefault != null) return { value: blankDefault };
    return { value: null, error: `${fieldLabel} is required.` };
  }
  const trimmed = raw.trim();
  const key = trimmed.toLowerCase().replace(/[_-]+/g, " ");
  const exact = dict[trimmed.toLowerCase()] ?? dict[key];
  if (exact) {
    return exact === trimmed
      ? { value: exact }
      : { value: exact, warning: `Normalized ${fieldLabel} '${trimmed}' to '${exact}'` };
  }
  return {
    value: null,
    error: `Unrecognized ${fieldLabel} '${trimmed}'. Provide a valid institutional value before importing.`,
  };
}

export const NORMALIZERS = {
  locationType: (raw?: string) => normalizeEnumStrict(raw, LOCATION_TYPE_MAP, null, "location type"),
  artworkStatus: (raw?: string) => {
    const trimmed = raw?.trim().toLowerCase() ?? "";
    if (trimmed === "returned_to_lender" || trimmed === "returned to lender" || trimmed === "returned") {
      return {
        value: null,
        error: `Status '${raw?.trim()}' indicates returned custody and cannot be imported as active in-storage inventory.`,
      };
    }
    return normalizeEnumStrict(raw, ARTWORK_STATUS_MAP, "in_storage", "status");
  },
  conditionGrade: (raw?: string) => normalizeEnumStrict(raw, CONDITION_MAP, "unassessed", "condition grade"),
  valuationType: (raw?: string) => normalizeEnumStrict(raw, VALUATION_TYPE_MAP, null, "valuation type"),
};
