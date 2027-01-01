import { pgTable, serial, integer, text, boolean, timestamp, index } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";

export const conditionReportsTable = pgTable(
  "condition_reports",
  {
    id: serial("id").primaryKey(),
    artworkId: integer("artwork_id").notNull().references(() => artworksTable.id),
    inspectionDate: text("inspection_date").notNull(),
    // The arrival this report belongs to, set by the database. Migration 0047.
    receiptId: integer("receipt_id"),
    receiptReview: text("receipt_review"),
    inspectorName: text("inspector_name").notNull(),
    conditionGrade: text("condition_grade").notNull(),
    checkReason: text("check_reason").notNull().default("routine"),
    summary: text("summary").notNull(),
    structuralNotes: text("structural_notes"),
    surfaceNotes: text("surface_notes"),
    environmentalNotes: text("environmental_notes"),
    treatmentRecommended: boolean("treatment_recommended").notNull().default(false),
    treatmentStatus: text("treatment_status").notNull().default("none"),
    nextCheckDue: text("next_check_due"),
    priority: text("priority").notNull().default("routine"),
    documentUrl: text("document_url"),
    documentFilename: text("document_filename"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_condition_reports_artwork_id").on(t.artworkId),
    index("condition_reports_latest_idx").on(t.artworkId, t.inspectionDate.desc(), t.id.desc()),
    index("idx_condition_reports_dated").on(t.inspectionDate.desc(), t.id.desc()),
  ],
);

export type ConditionReportRow = typeof conditionReportsTable.$inferSelect;
export type InsertConditionReportRow = typeof conditionReportsTable.$inferInsert;
