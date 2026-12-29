import { pgTable, integer, text, timestamp } from "drizzle-orm/pg-core";

export const sessionPolicyTable = pgTable("session_policy", {
  id: integer("id").primaryKey(),
  maxSessions: integer("max_sessions"),
  overflow: text("overflow").notNull().default("replace_oldest"),
  idleMinutes: integer("idle_minutes").notNull().default(10080),
  absoluteHours: integer("absolute_hours").notNull().default(720),
  adminMaxSessions: integer("admin_max_sessions"),
  adminIdleMinutes: integer("admin_idle_minutes"),
  adminAbsoluteHours: integer("admin_absolute_hours"),
  presenceSeconds: integer("presence_seconds").notNull().default(120),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
