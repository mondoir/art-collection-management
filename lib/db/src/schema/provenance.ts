import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";
import { authoritiesTable } from "./authorities";

export const provenanceEntriesTable = pgTable("provenance_entries", {
  id: serial("id").primaryKey(),
  artworkId: integer("artwork_id").notNull().references(() => artworksTable.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  ownerName: text("owner_name").notNull().default(""),
  authorityId: integer("authority_id").references(() => authoritiesTable.id),
  method: text("method").notNull(),
  certainty: text("certainty").notNull(),
  dateFrom: text("date_from"),
  dateTo: text("date_to"),
  place: text("place"),
  source: text("source"),
  note: text("note"),
  isPublic: boolean("is_public").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("idx_provenance_entries_work").on(table.artworkId, table.position, table.id),
  index("idx_provenance_entries_authority").on(table.authorityId),
  check("provenance_entries_owner", sql`${table.method} = 'unknown' OR ${table.ownerName} <> ''`),
]);
