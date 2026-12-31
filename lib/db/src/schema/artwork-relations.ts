import { sql } from "drizzle-orm";
import { check, integer, pgTable, serial, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";

// part_of: artworkId is a part of relatedId. pair and related read the same both
// ways and are stored once, with the lower id first.
export const artworkRelationsTable = pgTable("artwork_relations", {
  id: serial("id").primaryKey(),
  artworkId: integer("artwork_id").notNull().references(() => artworksTable.id, { onDelete: "cascade" }),
  relatedId: integer("related_id").notNull().references(() => artworksTable.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique().on(table.artworkId, table.relatedId, table.kind),
  uniqueIndex("uq_artwork_relations_whole").on(table.artworkId).where(sql`${table.kind} = 'part_of'`),
  check("artwork_relations_two_works", sql`${table.artworkId} <> ${table.relatedId}`),
]);
