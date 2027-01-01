import { pgTable, serial, integer, text, numeric, timestamp, index } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";

export const valuationsTable = pgTable(
  "valuations",
  {
    id: serial("id").primaryKey(),
    artworkId: integer("artwork_id").notNull().references(() => artworksTable.id),
    valuationType: text("valuation_type").notNull(),
    amountAed: numeric("amount_aed", { precision: 18, scale: 4 }).notNull(),
    currency: text("currency").notNull(),
    valuerName: text("valuer_name").notNull(),
    valuerOrganization: text("valuer_organization"),
    valuationDate: text("valuation_date").notNull(),
    renewalDueDate: text("renewal_due_date"),
    vatTreatment: text("vat_treatment"),
    notes: text("notes"),
    documentUrl: text("document_url"),
    documentFilename: text("document_filename"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_valuations_artwork_id").on(t.artworkId),
    index("valuations_latest_idx").on(t.artworkId, t.valuationDate.desc(), t.id.desc()),
    index("idx_valuations_dated").on(t.valuationDate.desc(), t.id.desc()),
  ],
);

export type ValuationRow = typeof valuationsTable.$inferSelect;
export type InsertValuationRow = typeof valuationsTable.$inferInsert;
