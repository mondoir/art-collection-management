import { index, integer, pgTable, serial, text, timestamp, uuid } from "drizzle-orm/pg-core";
// Append-only. Who archives say caused an event of rights_history.
export const rightsAttributionsTable = pgTable(
  "rights_attributions",
  {
    id: serial("id").primaryKey(),
    eventKey: uuid("event_key").notNull(),
    actorKind: text("actor_kind").notNull(),
    actorId: integer("actor_id"),
    actor: text("actor"),
    reason: text("reason"),
    actorEvidence: uuid("actor_evidence"),
    sourceInstallation: uuid("source_installation"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("rights_attributions_event").on(t.eventKey)],
);
