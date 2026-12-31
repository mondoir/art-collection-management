import { sql } from "drizzle-orm";
import { check, integer, numeric, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";

/** One row for each work that has any of these recorded. */
export const artworkDescriptionsTable = pgTable("artwork_descriptions", {
  artworkId: integer("artwork_id").primaryKey().references(() => artworksTable.id, { onDelete: "cascade" }),
  rightsUri: text("rights_uri"),
  alternativeTitles: text("alternative_titles").array().notNull().default([]),
  editionState: text("edition_state"),
  heightCm: numeric("height_cm", { precision: 10, scale: 2 }),
  widthCm: numeric("width_cm", { precision: 10, scale: 2 }),
  depthCm: numeric("depth_cm", { precision: 10, scale: 2 }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check("artwork_descriptions_height_cm_check", sql`${t.heightCm} > 0`),
  check("artwork_descriptions_width_cm_check", sql`${t.widthCm} > 0`),
  check("artwork_descriptions_depth_cm_check", sql`${t.depthCm} > 0`),
]);
