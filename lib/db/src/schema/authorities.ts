import { integer, pgTable, serial, text, timestamp, unique, type AnyPgColumn } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";

// A person, organisation, place or term, recorded once. Two with the same name
// are two records; a detail such as life dates tells them apart.
export const authoritiesTable = pgTable("authorities", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  label: text("label").notNull(),
  detail: text("detail"),
  otherNames: text("other_names").array().notNull().default([]),
  broaderId: integer("broader_id").references((): AnyPgColumn => authoritiesTable.id),
  externalUri: text("external_uri"),
  note: text("note"),
  mergedIntoId: integer("merged_into_id").references((): AnyPgColumn => authoritiesTable.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const artworkAuthoritiesTable = pgTable("artwork_authorities", {
  id: serial("id").primaryKey(),
  artworkId: integer("artwork_id").notNull().references(() => artworksTable.id, { onDelete: "cascade" }),
  authorityId: integer("authority_id").notNull().references(() => authoritiesTable.id),
  role: text("role").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [unique().on(table.artworkId, table.authorityId, table.role)]);

export type AuthorityRow = typeof authoritiesTable.$inferSelect;
