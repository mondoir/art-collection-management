import {
  boolean,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
const instant = (name: string) => timestamp(name, { withTimezone: true });
export const filePublicationTable = pgTable(
  "file_publication",
  {
    id: uuid("id").primaryKey(),
    bucket: text("bucket").notNull(),
    name: text("name").notNull(),
    digest: text("digest").notNull(),
    published: boolean("published").notNull().default(false),
    settled: boolean("settled").notNull().default(false),
    quarantinedAt: instant("quarantined_at"),
    approvedAt: instant("approved_at"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    deletedAt: instant("deleted_at"),
  },
  (t) => [
    unique().on(t.bucket, t.name),
    index("file_quarantine")
      .on(t.quarantinedAt, t.id)
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);
