import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";
import { conditionReportsTable } from "./condition-reports";
import { loansTable } from "./loans";
import { locationsTable } from "./locations";
import { movementsTable } from "./movements";

export const exhibitionsTable = pgTable("exhibitions", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  organiser: text("organiser"),
  summary: text("summary"),
  cancelled: boolean("cancelled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const exhibitionVenuesTable = pgTable("exhibition_venues", {
  id: serial("id").primaryKey(),
  exhibitionId: integer("exhibition_id").notNull().references(() => exhibitionsTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  city: text("city"),
  locationId: integer("location_id").references(() => locationsTable.id),
  opensOn: text("opens_on"),
  closesOn: text("closes_on"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("idx_exhibition_venues_exhibition").on(t.exhibitionId),
  check("exhibition_venues_dates", sql`${t.opensOn} IS NULL OR ${t.closesOn} IS NULL OR ${t.closesOn} >= ${t.opensOn}`),
]);

export const exhibitionObjectsTable = pgTable("exhibition_objects", {
  id: serial("id").primaryKey(),
  exhibitionId: integer("exhibition_id").notNull().references(() => exhibitionsTable.id, { onDelete: "cascade" }),
  artworkId: integer("artwork_id").notNull().references(() => artworksTable.id, { onDelete: "cascade" }),
  catalogueNumber: text("catalogue_number"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [unique().on(t.exhibitionId, t.artworkId), index("idx_exhibition_objects_artwork").on(t.artworkId)]);

/** One loan, movement or condition report that belongs to a work's part in an exhibition. */
export const exhibitionRecordsTable = pgTable("exhibition_records", {
  id: serial("id").primaryKey(),
  exhibitionObjectId: integer("exhibition_object_id").notNull().references(() => exhibitionObjectsTable.id, { onDelete: "cascade" }),
  loanId: integer("loan_id").references(() => loansTable.id, { onDelete: "cascade" }),
  movementId: integer("movement_id").references(() => movementsTable.id, { onDelete: "cascade" }),
  conditionReportId: integer("condition_report_id").references(() => conditionReportsTable.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique().on(t.exhibitionObjectId, t.loanId),
  unique().on(t.exhibitionObjectId, t.movementId),
  unique().on(t.exhibitionObjectId, t.conditionReportId),
  check("exhibition_records_one", sql`num_nonnulls(${t.loanId}, ${t.movementId}, ${t.conditionReportId}) = 1`),
]);
