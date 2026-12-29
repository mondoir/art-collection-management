import { pgTable, serial, integer, text, real, timestamp } from "drizzle-orm/pg-core";
import { counterpartiesTable } from "./counterparties";

export const locationsTable = pgTable("locations", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  counterpartyId: integer("counterparty_id").references(() => counterpartiesTable.id),
  counterpartySite: text("counterparty_site"),
  name: text("name").notNull(),
  locationType: text("location_type").notNull(),
  building: text("building").notNull(),
  floor: text("floor"),
  room: text("room"),
  storageUnit: text("storage_unit"),
  temperatureTargetC: real("temperature_target_c"),
  humidityTargetPct: real("humidity_target_pct"),
  securityTier: text("security_tier").notNull().default("tier_2_restricted"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export type LocationRow = typeof locationsTable.$inferSelect;
export type InsertLocationRow = typeof locationsTable.$inferInsert;
