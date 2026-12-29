import {
  pgTable,
  serial,
  uuid,
  integer,
  text,
  boolean,
  timestamp,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
// Revisions have no cascading FK: replacing the catalogue cannot destroy this history.
export const permanentRegisterTable = pgTable(
  "permanent_register",
  {
    id: serial("id").primaryKey(),
    registerId: uuid("register_id").notNull(),
    custodyRecord: text("custody_record"),
    revision: integer("revision").notNull(),
    objectNumber: text("object_number").notNull(),
    accessionNumber: text("accession_number"),
    previousNumber: text("previous_number"),
    otherNumbers: text("other_numbers"),
    title: text("title").notNull(),
    artistMaker: text("artist_maker").notNull(),
    legalStatus: text("legal_status").notNull(),
    deaccessioned: boolean("deaccessioned").notNull(),
    annotation: text("annotation"),
    event: text("event").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    unique().on(t.registerId, t.revision),
    index("idx_register_object_number").on(sql`lower(btrim(${t.objectNumber}))`),
    index("idx_register_accession_number").on(
      sql`lower(btrim(${t.accessionNumber}))`,
    ),
  ],
);
