import { pgTable, serial, integer, boolean, text, timestamp, index, uuid } from "drizzle-orm/pg-core";

export const auditLogsTable = pgTable(
  "audit_logs",
  {
    id: serial("id").primaryKey(),
    procedure: text("procedure").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: integer("entity_id"),
    summary: text("summary").notNull(),
    actorUserId: integer("actor_user_id"),
    actorName: text("actor_name").notNull().default("System"),
    actorEmail: text("actor_email"),
    actorRole: text("actor_role"),
    detailsJson: text("details_json"),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    // Identity across installations. The serial id only orders rows in this one.
    // The database fills the origin of local rows, see migration 0026.
    eventKey: uuid("event_key").defaultRandom().notNull().unique(),
    sourceInstallation: uuid("source_installation"),
    sourceId: integer("source_id"),
    identityConflict: boolean("identity_conflict").default(false).notNull(),
  },
  (t) => [
    index("idx_audit_logs_created").on(t.createdAt.desc(), t.id.desc()),
    index("idx_audit_logs_created_at").on(t.createdAt),
    index("idx_audit_logs_procedure").on(t.procedure),
  ],
);

export type AuditLogRow = typeof auditLogsTable.$inferSelect;
export type InsertAuditLogRow = typeof auditLogsTable.$inferInsert;
