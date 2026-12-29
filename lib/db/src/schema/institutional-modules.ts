import { pgTable, serial, integer, text, numeric, timestamp, index } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";
import { conditionReportsTable } from "./condition-reports";
import { locationsTable } from "./locations";
import { mediaAssetsTable } from "./media";

/** F16: Use of Collections booking register (exhibitions, research, photography, handling, study). */
export const collectionUsesTable = pgTable(
  "collection_uses",
  {
    id: serial("id").primaryKey(),
    useNumber: text("use_number").notNull().unique(),
    artworkId: integer("artwork_id").notNull().references(() => artworksTable.id, { onDelete: "cascade" }),
    useType: text("use_type").notNull(),
    requesterName: text("requester_name").notNull(),
    requesterOrg: text("requester_org"),
    purpose: text("purpose").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    status: text("status").notNull().default("requested"),
    requestedByUserId: integer("requested_by_user_id"),
    approvedBy: text("approved_by"),
    approvedByUserId: integer("approved_by_user_id"),
    restrictions: text("restrictions"),
    outputNotes: text("output_notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_collection_uses_artwork").on(t.artworkId)],
);

/** F16: Collections Review register with methodology, significance, and recommendations. */
export const collectionReviewsTable = pgTable("collection_reviews", {
  id: serial("id").primaryKey(),
  reviewNumber: text("review_number").notNull().unique(),
  title: text("title").notNull(),
  scope: text("scope").notNull(),
  criteriaMethodology: text("criteria_methodology").notNull(),
  assessorName: text("assessor_name").notNull(),
  reviewDate: text("review_date").notNull(),
  artworkId: integer("artwork_id").references(() => artworksTable.id, { onDelete: "set null" }),
  significanceSummary: text("significance_summary"),
  recommendation: text("recommendation").notNull().default("retain"),
  actionOwner: text("action_owner"),
  dueDate: text("due_date"),
  status: text("status").notNull().default("planned"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** F17: Conservation treatment lifecycle with separate authorization and outcome tracking. */
export const conservationTreatmentsTable = pgTable(
  "conservation_treatments",
  {
    id: serial("id").primaryKey(),
    treatmentNumber: text("treatment_number").notNull().unique(),
    artworkId: integer("artwork_id").notNull().references(() => artworksTable.id, { onDelete: "cascade" }),
    conditionReportId: integer("condition_report_id").references(() => conditionReportsTable.id, { onDelete: "set null" }),
    proposedBy: text("proposed_by").notNull(),
    proposedByUserId: integer("proposed_by_user_id"),
    authorizedBy: text("authorized_by"),
    authorizedByUserId: integer("authorized_by_user_id"),
    practitionerName: text("practitioner_name").notNull(),
    methodAndMaterials: text("method_and_materials").notNull(),
    riskNotes: text("risk_notes"),
    startDate: text("start_date"),
    completionDate: text("completion_date"),
    costAmount: numeric("cost_amount", { precision: 18, scale: 4 }),
    currency: text("currency").notNull(),
    outcomeNotes: text("outcome_notes"),
    nextReviewDate: text("next_review_date"),
    status: text("status").notNull().default("proposed"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_conservation_treatments_artwork").on(t.artworkId)],
);

/** F18: Insurance & Indemnity policy register. */
export const insurancePoliciesTable = pgTable("insurance_policies", {
  id: serial("id").primaryKey(),
  policyNumber: text("policy_number").notNull().unique(),
  insurerName: text("insurer_name").notNull(),
  insuredParty: text("insured_party").notNull(),
  coverageType: text("coverage_type").notNull().default("all_risks"),
  coverageAmount: numeric("coverage_amount", { precision: 18, scale: 4 }).notNull(),
  currency: text("currency").notNull(),
  deductibleAmount: numeric("deductible_amount", { precision: 18, scale: 4 }),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  territory: text("territory"),
  exclusions: text("exclusions"),
  documentUrl: text("document_url"),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  // Terms that applied before a renewal or correction, oldest first. Migration 0043.
  periodHistory: text("period_history").notNull().default("[]"),
  revision: integer("revision").notNull().default(1),
});

/** F18: Emergency planning, salvage priorities, and drill register. */
export const emergencyPlansTable = pgTable("emergency_plans", {
  id: serial("id").primaryKey(),
  planCode: text("plan_code").notNull().unique(),
  title: text("title").notNull(),
  version: text("version").notNull().default("1.0"),
  locationId: integer("location_id").references(() => locationsTable.id, { onDelete: "set null" }),
  riskAssessmentSummary: text("risk_assessment_summary").notNull(),
  salvageInstructions: text("salvage_instructions").notNull(),
  emergencyContactsJson: text("emergency_contacts_json"),
  lastDrillDate: text("last_drill_date"),
  nextReviewDate: text("next_review_date"),
  offsiteCopyLocation: text("offsite_copy_location"),
  ownerName: text("owner_name").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** F20: Digital reproduction master and rights provenance register. */
export const reproductionRecordsTable = pgTable(
  "reproduction_records",
  {
    id: serial("id").primaryKey(),
    reproductionNumber: text("reproduction_number").notNull().unique(),
    artworkId: integer("artwork_id").notNull().references(() => artworksTable.id, { onDelete: "cascade" }),
    mediaAssetId: integer("media_asset_id").references(() => mediaAssetsTable.id, { onDelete: "set null" }),
    masterFilename: text("master_filename").notNull(),
    masterSha256: text("master_sha256"),
    creatorPhotographer: text("creator_photographer").notNull(),
    creationDate: text("creation_date").notNull(),
    rightsOwner: text("rights_owner").notNull(),
    licenseTerms: text("license_terms"),
    permittedUses: text("permitted_uses"),
    expiryDate: text("expiry_date"),
    creditLine: text("credit_line"),
    status: text("status").notNull().default("master_archived"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_reproduction_records_artwork").on(t.artworkId)],
);
