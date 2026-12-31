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
