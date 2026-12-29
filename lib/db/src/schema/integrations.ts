import { pgTable, text, integer, jsonb, timestamp, boolean } from "drizzle-orm/pg-core";

/** One row for each integration set in the application. Not part of any collection archive. */
export const integrationSettingsTable = pgTable("integration_settings", {
  name: text("name").primaryKey(),
  revision: integer("revision").notNull(),
  /** False after an administrator returns to the server variables. */
  active: boolean("active").notNull(),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull(),
  secret: jsonb("secret").$type<{ format: 1; keyId: string; nonce: string; data: string }>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  updatedBy: text("updated_by").notNull(),
});
