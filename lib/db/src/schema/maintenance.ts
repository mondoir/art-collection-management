import { boolean, uuid, pgTable, integer, text, timestamp, jsonb } from "drizzle-orm/pg-core";

// Runtime control state is intentionally never included in collection archives.
export const maintenanceTable = pgTable("collection_maintenance", {
  id: integer("id").primaryKey(),
  installationId: uuid("installation_id").defaultRandom().notNull(),
  bootstrapClosed: boolean("bootstrap_closed").notNull().default(false),
  generation: integer("generation").notNull().default(0),
  phase: text("phase").notNull().default("idle"),
  owner: text("owner"),
  files: jsonb("files"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});
