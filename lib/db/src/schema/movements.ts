import { pgTable, serial, integer, text, timestamp, index } from "drizzle-orm/pg-core";
import { artworksTable } from "./artworks";
import { locationsTable } from "./locations";

export const movementsTable = pgTable(
  "movements",
  {
    id: serial("id").primaryKey(),
    artworkId: integer("artwork_id").notNull().references(() => artworksTable.id),
    fromLocationId: integer("from_location_id").references(() => locationsTable.id),
    toLocationId: integer("to_location_id").notNull().references(() => locationsTable.id),
    movedAt: text("moved_at").notNull(),
    // The arrival this placement belongs to, set by the database. Migration 0047.
    receiptId: integer("receipt_id"),
    // Set where the arrival could not be told; a registrar decides. Migration 0049.
    receiptReview: text("receipt_review"),
    reason: text("reason").notNull(),
    authorizedBy: text("authorized_by").notNull(),
    handlerName: text("handler_name"),
    plannedReturnDate: text("planned_return_date"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_movements_artwork_id").on(t.artworkId),
    index("idx_movements_moved").on(t.movedAt.desc(), t.id.desc()),
  ],
);

export type MovementRow = typeof movementsTable.$inferSelect;
export type InsertMovementRow = typeof movementsTable.$inferInsert;
