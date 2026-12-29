import { pgTable, integer, text, timestamp } from "drizzle-orm/pg-core";

export const networkPolicyTable = pgTable("network_policy", {
  id: integer("id").primaryKey(),
  mode: text("mode").notNull().default("any"),
  allowed: text("allowed").notNull().default(""),
  scope: text("scope").notNull().default("everyone"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
