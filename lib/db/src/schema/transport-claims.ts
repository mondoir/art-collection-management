// Shipments of a loan or an exit, and insurance claims with the works they cover.
import { pgTable, serial, integer, text, numeric, timestamp, index, unique } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";
import { loansTable } from "./loans";
import { entryExitsTable } from "./entry-exits";
import { incidentsTable } from "./registrar-workflows";
import { insurancePoliciesTable } from "./institutional-modules";

const stamps = () => ({
  revision: integer("revision").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const shipmentsTable = pgTable("shipments", {
  id: serial("id").primaryKey(),
  loanId: integer("loan_id").references(() => loansTable.id),
  entryExitId: integer("entry_exit_id").references(() => entryExitsTable.id),
  carrier: text("carrier").notNull(),
  courierName: text("courier_name"),
  crates: text("crates"),
  waybill: text("waybill"),
  customsReference: text("customs_reference"),
  fromPlace: text("from_place"),
  toPlace: text("to_place"),
  dispatchDate: text("dispatch_date"),
  arrivalDate: text("arrival_date"),
  packingCondition: text("packing_condition"),
  unpackingCondition: text("unpacking_condition"),
  notes: text("notes"),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  ...stamps(),
}, (t) => [index("idx_shipments_created").on(t.createdAt.desc(), t.id.desc())]);

export const insuranceClaimsTable = pgTable("insurance_claims", {
  id: serial("id").primaryKey(),
  claimNumber: text("claim_number").notNull().unique(),
  policyId: integer("policy_id").notNull().references(() => insurancePoliciesTable.id),
  incidentId: integer("incident_id").references(() => incidentsTable.id),
  notifiedDate: text("notified_date").notNull(),
  status: text("status").notNull().default("notified"),
  currency: text("currency").notNull(),
  claimedAmount: numeric("claimed_amount", { precision: 18, scale: 4 }),
  excessAmount: numeric("excess_amount", { precision: 18, scale: 4 }),
  settledAmount: numeric("settled_amount", { precision: 18, scale: 4 }),
  settlementDate: text("settlement_date"),
  documentReference: text("document_reference"),
  notes: text("notes"),
  ...stamps(),
}, (t) => [index("idx_insurance_claims_created").on(t.createdAt.desc(), t.id.desc())]);

export const insuranceClaimObjectsTable = pgTable("insurance_claim_objects", {
  id: serial("id").primaryKey(),
  claimId: integer("claim_id").notNull().references(() => insuranceClaimsTable.id, { onDelete: "cascade" }),
  artworkId: integer("artwork_id").notNull().references(() => artworksTable.id),
}, (t) => [unique("insurance_claim_objects_once").on(t.claimId, t.artworkId), index("idx_insurance_claim_objects_artwork").on(t.artworkId)]);
