import { pgTable, serial, text, integer, timestamp, uuid } from "drizzle-orm/pg-core";

export const migrationBatchesTable = pgTable("migration_batches", {
  id: serial("id").primaryKey(),
  batchCode: text("batch_code").notNull().unique(),
  entityType: text("entity_type").notNull(), // 'locations' | 'artworks' | 'valuations'
  sourceSystem: text("source_system").notNull().default("generic_spreadsheet"),
  sourceFilename: text("source_filename").notNull(),
  sourceSha256: text("source_sha256").notNull(),
  // Named by the browser for each confirmed import. Migration 0044.
  operationId: uuid("operation_id").unique(),
  duplicatePolicy: text("duplicate_policy").notNull().default("fail"), // 'fail' | 'skip'
  totalRows: integer("total_rows").notNull().default(0),
  createdCount: integer("created_count").notNull().default(0),
  skippedCount: integer("skipped_count").notNull().default(0),
  importedIdsJson: text("imported_ids_json").notNull().default("[]"),
  status: text("status").notNull().default("committed"), // 'committed' | 'rolled_back'
  importedBy: text("imported_by").notNull(),
  importedByUserId: integer("imported_by_user_id"),
  rolledBackBy: text("rolled_back_by"),
  rolledBackAt: timestamp("rolled_back_at", { withTimezone: true }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type MigrationBatchRow = typeof migrationBatchesTable.$inferSelect;
export type InsertMigrationBatchRow = typeof migrationBatchesTable.$inferInsert;

/** The life of one confirmed import. Migrations 0046 and 0048. Not part of backups. */
export const importOperationsTable = pgTable("import_operations", {
  id: uuid("id").primaryKey(),
  userId: integer("user_id").notNull(),
  // Who and which collection the reference belongs to. Numbers are only a record.
  actorIdentity: uuid("actor_identity"),
  collectionGeneration: integer("collection_generation"),
  invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
  fingerprint: text("fingerprint").notNull(),
  filename: text("filename").notNull(),
  state: text("state").notNull(), // 'running' | 'committed' | 'failed' | 'cancelled'
  batchId: integer("batch_id"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
