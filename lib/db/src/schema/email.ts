import { pgTable, serial, integer, text, timestamp, unique, index } from "drizzle-orm/pg-core";
import { orgUsersTable } from "./users";

const owner = () =>
  integer("user_id")
    .notNull()
    .references(() => orgUsersTable.id, { onDelete: "cascade" });

export const passwordResetTokensTable = pgTable(
  "password_reset_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: owner(),
    generation: integer("generation").notNull(),
    securityRevision: integer("security_revision").notNull(),
    passwordMark: text("password_mark").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_password_reset_tokens_user").on(t.userId)],
);

export const notificationPreferencesTable = pgTable("notification_preferences", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => orgUsersTable.id, { onDelete: "cascade" }),
  kinds: text("kinds").notNull().default(""),
});

export const notificationDeliveriesTable = pgTable(
  "notification_deliveries",
  {
    id: serial("id").primaryKey(),
    userId: owner(),
    kind: text("kind").notNull(),
    eventKey: text("event_key").notNull(),
    status: text("status").notNull(),
    attempts: integer("attempts").notNull().default(1),
    issue: text("issue"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    unique("notification_deliveries_user_id_event_key_key").on(t.userId, t.eventKey),
    index("idx_notification_deliveries_updated").on(t.updatedAt.desc()),
  ],
);
