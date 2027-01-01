import { pgTable, serial, text, integer, boolean, timestamp, index, uuid } from "drizzle-orm/pg-core";

export const orgUsersTable = pgTable("org_users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  // Names the person across restores, which reuse numbers. Migration 0048.
  identity: uuid("identity").defaultRandom().notNull().unique("org_users_identity_unique"),
  fullName: text("full_name").notNull(),
  role: text("role").notNull().default("registrar"),
  department: text("department"),
  status: text("status").notNull().default("active"),
  passwordHash: text("password_hash"),
  failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  // Advances when an administrator changes role, status or credentials, so a stale
  // screen cannot act. A user changing their own password must not block a reset.
  securityRevision: integer("security_revision").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type OrgUserRow = typeof orgUsersTable.$inferSelect;
export type InsertOrgUserRow = typeof orgUsersTable.$inferInsert;

export const userSessionsTable = pgTable(
  "user_sessions",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => orgUsersTable.id, { onDelete: "cascade" }),
    generation: integer("generation").notNull().default(0),
    csrfToken: text("csrf_token").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    // Set when a sign-out took effect but its audit entry could not be written yet.
    signOutAuditPendingAt: timestamp("sign_out_audit_pending_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_user_sessions_user_id").on(t.userId),
    index("idx_user_sessions_expires_at").on(t.expiresAt),
  ],
);

export type UserSessionRow = typeof userSessionsTable.$inferSelect;
export type InsertUserSessionRow = typeof userSessionsTable.$inferInsert;
