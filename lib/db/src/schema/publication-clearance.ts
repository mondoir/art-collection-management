import { date, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";
export const publicationClearance = pgTable("publication_clearance", {
  artworkId: integer("artwork_id")
    .primaryKey()
    .references(() => artworksTable.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  channel: text("channel").notNull(),
  purpose: text("purpose").notNull(),
  reviewerId: integer("reviewer_id").notNull(),
  reviewer: text("reviewer").notNull(),
  holder: text("holder").notNull(),
  evidence: text("evidence").notNull(),
  begins: date("begins").notNull(),
  expires: date("expires").notNull(),
  mediaId: integer("media_id"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});
