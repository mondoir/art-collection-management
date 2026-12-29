import { pgTable, serial, integer, text, timestamp, index, primaryKey } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";
import { entryExitsTable } from "./entry-exits";
import { loansTable } from "./loans";
import { locationsTable } from "./locations";

/** F2: Acquisition proposal, governing approval, due diligence, and proof of title before accessioning. */
export const acquisitionsTable = pgTable(
  "acquisitions",
  {
    id: serial("id").primaryKey(),
    proposalNumber: text("proposal_number").notNull().unique(),
    entryExitId: integer("entry_exit_id").references(() => entryExitsTable.id),
    artworkId: integer("artwork_id").references(() => artworksTable.id),
    objectSummary: text("object_summary").notNull(),
    proposedBy: text("proposed_by").notNull(),
    proposedByUserId: integer("proposed_by_user_id"),
    acquisitionMethod: text("acquisition_method").notNull().default("purchase"),
    policyFitNotes: text("policy_fit_notes"),
    dueDiligenceNotes: text("due_diligence_notes"),
    status: text("status").notNull().default("proposed"),
    approvedBy: text("approved_by"),
    approvedByUserId: integer("approved_by_user_id"),
    approvalDate: text("approval_date"),
    rejectedBy: text("rejected_by"),
    rejectedAt: text("rejected_at"),
    titleDocumentType: text("title_document_type"),
    titleDocumentRef: text("title_document_ref"),
    titleDocumentUrl: text("title_document_url"),
    titleTransferDate: text("title_transfer_date"),
    donorTerms: text("donor_terms"),
    fundingSource: text("funding_source"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_acquisitions_status").on(t.status)],
);

/** Physical location audit sessions with two-person verification and discrepancy resolution. */
export const locationAuditsTable = pgTable(
  "location_audits",
  {
    id: serial("id").primaryKey(),
    auditNumber: text("audit_number").notNull().unique(),
    locationId: integer("location_id").notNull().references(() => locationsTable.id),
    conductedBy: text("conducted_by").notNull(),
    conductedByUserId: integer("conducted_by_user_id"),
    verifiedBy: text("verified_by"),
    verifiedByUserId: integer("verified_by_user_id"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    auditDate: text("audit_date").notNull(),
    expectedCount: integer("expected_count").notNull().default(0),
    foundCount: integer("found_count").notNull().default(0),
    expectedArtworkIdsJson: text("expected_artwork_ids_json"),
    foundArtworkIdsJson: text("found_artwork_ids_json"),
    missingArtworkIdsJson: text("missing_artwork_ids_json"),
    unexpectedArtworkIdsJson: text("unexpected_artwork_ids_json"),
    unexpectedNotes: text("unexpected_notes"),
    discrepancyStatus: text("discrepancy_status").notNull().default("none"),
    resolutionNotes: text("resolution_notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_location_audits_location_id").on(t.locationId)],
);

/** F9: Documentation planning objectives, targets, and progress reviews. */
export const documentationPlansTable = pgTable("documentation_plans", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  objective: text("objective").notNull(),
  targetProcedure: text("target_procedure").notNull(),
  targetDate: text("target_date"),
  ownerName: text("owner_name").notNull(),
  status: text("status").notNull().default("planned"),
  progressPercent: integer("progress_percent").notNull().default(0),
  lastReviewDate: text("last_review_date"),
  reviewNotes: text("review_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Damage and loss incident register. */
export const incidentsTable = pgTable(
  "incidents",
  {
    id: serial("id").primaryKey(),
    incidentNumber: text("incident_number").notNull().unique(),
    artworkId: integer("artwork_id").references(() => artworksTable.id),
    incidentType: text("incident_type").notNull(),
    discoveredDate: text("discovered_date").notNull(),
    discoveredBy: text("discovered_by").notNull(),
    circumstances: text("circumstances").notNull(),
    immediateAction: text("immediate_action"),
    ownerNotifiedAt: text("owner_notified_at"),
    policeRef: text("police_ref"),
    insuranceClaimRef: text("insurance_claim_ref"),
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_incidents_status").on(t.status)],
);

/** F9: Server-persisted guided workflow checklist progress. */
export const checklistProgressTable = pgTable(
  "checklist_progress",
  {
    id: serial("id").primaryKey(),
    workflowKey: text("workflow_key").notNull(),
    artworkId: integer("artwork_id").references(() => artworksTable.id),
    stepKey: text("step_key").notNull(),
    completedBy: text("completed_by").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_checklist_workflow_artwork").on(t.workflowKey, t.artworkId)],
);

/** G12: Multi-object relational join tables for loans and entry/exit receipts. */
export const loanObjectsTable = pgTable(
  "loan_objects",
  {
    loanId: integer("loan_id").notNull().references(() => loansTable.id, { onDelete: "cascade" }),
    artworkId: integer("artwork_id").notNull().references(() => artworksTable.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.loanId, t.artworkId] }), index("idx_loan_objects_artwork_id").on(t.artworkId)],
);

export const entryExitObjectsTable = pgTable(
  "entry_exit_objects",
  {
    entryExitId: integer("entry_exit_id").notNull().references(() => entryExitsTable.id, { onDelete: "cascade" }),
    artworkId: integer("artwork_id").notNull().references(() => artworksTable.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.entryExitId, t.artworkId] }),
    index("idx_entry_exit_objects_artwork_id").on(t.artworkId),
  ],
);

export type AcquisitionRow = typeof acquisitionsTable.$inferSelect;
export type LocationAuditRow = typeof locationAuditsTable.$inferSelect;
export type DocumentationPlanRow = typeof documentationPlansTable.$inferSelect;
export type IncidentRow = typeof incidentsTable.$inferSelect;
export type ChecklistProgressRow = typeof checklistProgressTable.$inferSelect;
