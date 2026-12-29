import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

// An outside institution or person that borrows or lends. Two of the same name
// are two records; the name alone never says which one is meant.
export const counterpartiesTable = pgTable("counterparties", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  locality: text("locality"),
  reference: text("reference"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export type CounterpartyRow = typeof counterpartiesTable.$inferSelect;
