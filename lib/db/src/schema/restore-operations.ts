import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** What became of each restore request (migration 0051). Never archived or replaced. */
export const restoreOperationsTable = pgTable("restore_operations", {
  id: uuid("id").primaryKey(),
  requestedBy: uuid("requested_by").notNull(),
  requestedByName: text("requested_by_name").notNull(),
  state: text("state").notNull().default("running"), // running | committed | unchanged
  archiveSha256: text("archive_sha256"),
  generation: integer("generation").notNull(),
  safetySnapshot: text("safety_snapshot"),
  message: text("message"),
  code: text("code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});
