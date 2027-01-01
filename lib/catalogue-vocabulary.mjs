// The controlled words of the catalogue. The server, the screens, the import and
// the demonstration all read this file, so they cannot drift apart.

/** Offered for classification. A collection may hold others; they stay filterable. */
export const CLASSIFICATIONS = Object.freeze([
  "Painting", "Sculpture", "Ceramics", "Photography", "Print", "Drawing", "Works on Paper", "Calligraphy",
  "Textile", "Decorative Arts", "Manuscript", "Installation", "New Media", "Mixed Media",
]);
/** Where an object is, or what happened to it. Register standing is the legal status. */
export const CUSTODY_STATUSES = Object.freeze(["in_storage", "on_display", "on_loan_out", "on_loan_in", "in_conservation", "deaccessioned"]);
export const LEGAL_STATUSES = Object.freeze(["permanent_collection", "loan_in", "temporary_deposit", "deaccessioned"]);

/** "painting " and "Painting" are one classification. Any other wording is kept as written. */
export function classificationTerm(raw) {
  const text = String(raw ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
  return CLASSIFICATIONS.find((term) => term.toLowerCase() === text.toLowerCase()) ?? text;
}

export const LOCATION_TYPES = Object.freeze(["storage_vault", "gallery", "conservation_lab", "external_loan", "quarantine", "transit", "offsite", "office"]);
/** Words earlier screens and imports stored for the same things. */
const LOCATION_WORDS = Object.freeze({ vault: "storage_vault", storage: "storage_vault", tier_1: "tier_1_high_security", tier_1_vault: "tier_1_high_security" });
export const locationWord = (value) => (Object.hasOwn(LOCATION_WORDS, value) ? LOCATION_WORDS[value] : value);
/** The custody status of a work that is moved to a place inside the institution. */
export const custodyStatusAt = (locationType) => (locationType === "gallery" ? "on_display" : locationType === "conservation_lab" ? "in_conservation" : "in_storage");
