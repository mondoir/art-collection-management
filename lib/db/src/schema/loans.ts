import { pgTable, serial, integer, text, numeric, boolean, timestamp, index } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";
import { counterpartiesTable } from "./counterparties";

export const loansTable = pgTable(
  "loans",
  {
    id: serial("id").primaryKey(),
    loanNumber: text("loan_number").notNull().unique(),
    loanType: text("loan_type").notNull(),
    artworkId: integer("artwork_id").notNull().references(() => artworksTable.id),
    institutionName: text("institution_name").notNull(),
    counterpartyId: integer("counterparty_id").references(() => counterpartiesTable.id),
    counterpartySite: text("counterparty_site"),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    exhibitionTitle: text("exhibition_title"),
    purpose: text("purpose"),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    status: text("status").notNull().default("requested"),
    requestedBy: text("requested_by"),
    requestedByUserId: integer("requested_by_user_id"),
    approvedBy: text("approved_by"),
    approvedAt: text("approved_at"),
    agreementSignedByStaff: text("agreement_signed_by_staff"),
    agreementSignedByCounterparty: text("agreement_signed_by_counterparty"),
    agreementSignedAt: text("agreement_signed_at"),
    agreementDocumentUrl: text("agreement_document_url"),
    insuranceCertificateUrl: text("insurance_certificate_url"),
    facilityReportUrl: text("facility_report_url"),
    artworkIdsJson: text("artwork_ids_json"),
    insuranceValueAed: numeric("insurance_value_aed", { precision: 18, scale: 4 }),
    currency: text("currency").notNull(),
    courierRequired: boolean("courier_required").notNull().default(true),
    specialConditions: text("special_conditions"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_loans_created").on(t.createdAt.desc(), t.id.desc()),
    index("idx_loans_start").on(t.startDate.desc(), t.id.desc()),
    index("idx_loans_artwork_id").on(t.artworkId),
    index("idx_loans_status").on(t.status),
  ],
);

export type LoanRow = typeof loansTable.$inferSelect;
export type InsertLoanRow = typeof loansTable.$inferInsert;
