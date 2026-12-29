import { pgTable, uuid, index, serial, integer, text, boolean, timestamp, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { artworksTable } from "./artworks";
import { counterpartiesTable } from "./counterparties";

export const entryExitsTable = pgTable("entry_exits", {
  id: serial("id").primaryKey(),
  receiptKey: uuid("receipt_key").notNull().defaultRandom().unique(),
  sourceLoanId: integer("source_loan_id"),
  procedureEvidence: text("procedure_evidence"),
  recordType: text("record_type").notNull(),
  referenceNumber: text("reference_number").notNull().unique(),
  artworkId: integer("artwork_id").references(() => artworksTable.id),
  objectSummary: text("object_summary").notNull(),
  counterpartyName: text("counterparty_name").notNull(),
  counterpartyId: integer("counterparty_id").references(() => counterpartiesTable.id),
  // How counterpartyId was assigned; null means of unknown origin (migration 0054).
  counterpartyBasis: text("counterparty_basis", { enum: ["recorded", "confirmed"] }),
  counterpartyContact: text("counterparty_contact"),
  ownerName: text("owner_name"),
  depositorName: text("depositor_name"),
  reason: text("reason").notNull(),
  recordedDate: text("recorded_date").notNull(),
  returnDate: text("return_date"),
  authorizedBy: text("authorized_by").notNull(),
  status: text("status").notNull().default("completed"),
  termsAccepted: boolean("terms_accepted").notNull().default(false),
  liabilityTerms: text("liability_terms"),
  riskNotes: text("risk_notes"),
  signedByCounterparty: text("signed_by_counterparty"),
  signedByStaff: text("signed_by_staff"),
  signedAt: text("signed_at"),
  documentUrl: text("document_url"),
  artworkIdsJson: text("artwork_ids_json"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("idx_entry_exits_recorded").on(t.recordedDate.desc(), t.id.desc()),
  check("entry_exits_counterparty_basis", sql`${t.counterpartyBasis} IS NULL OR (${t.counterpartyId} IS NOT NULL AND ${t.counterpartyBasis} IN ('recorded', 'confirmed'))`),
]);

export type EntryExitRow = typeof entryExitsTable.$inferSelect;
export type InsertEntryExitRow = typeof entryExitsTable.$inferInsert;

// Local history is independent of catalogue replacement and numeric row IDs.
export const receiptHistoryTable = pgTable('receipt_history',{
 receiptKey: uuid('receipt_key').primaryKey(),document:text('document').notNull(),
});
