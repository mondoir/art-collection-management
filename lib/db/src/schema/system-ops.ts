import { bigint, pgTable, serial, text, integer, timestamp, boolean } from "drizzle-orm/pg-core";
import { latestReleaseUrl } from "../../../release-identity.mjs";

export const backupSettingsTable = pgTable("backup_settings", {
  id: serial("id").primaryKey(),
  autoBackupEnabled: boolean("auto_backup_enabled").notNull().default(true),
  scheduleHourUtc: integer("schedule_hour_utc").notNull().default(2),
  localRetentionDays: integer("local_retention_days").notNull().default(14),
  offsiteEnabled: boolean("offsite_enabled").notNull().default(false),
  offsiteProvider: text("offsite_provider").notNull().default("s3"),
  offsiteEndpoint: text("offsite_endpoint"),
  offsiteBucket: text("offsite_bucket"),
  offsiteRegion: text("offsite_region").notNull().default("us-east-1"),
  offsitePrefix: text("offsite_prefix").notNull().default("mondoir-backups/"),
  offsiteRetentionDays: integer("offsite_retention_days").notNull().default(30),
  encryptionEnabled: boolean("encryption_enabled").notNull().default(true),
  encryptionKeyHint: text("encryption_key_hint"),
  updateManifestUrl: text("update_manifest_url").notNull().default(latestReleaseUrl),
  autoCheckUpdates: boolean("auto_check_updates").notNull().default(false),
  lastUpdateCheckAt: timestamp("last_update_check_at", { withTimezone: true }),
  lastKnownVersion: text("last_known_version"),
  lastKnownReleaseDate: text("last_known_release_date"),
  lastKnownReleaseNotes: text("last_known_release_notes"),
  lastVerifiedCheckAt: timestamp("last_verified_check_at", { withTimezone: true }),
  lastCheckFailure: text("last_check_failure"),
  lastKnownSecurity: boolean("last_known_security").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  // Raised by migration 0040 when a person changes the policy.
  revision: integer("revision").notNull().default(1),
  lastScheduledAt: timestamp("last_scheduled_at", { withTimezone: true }),
  lastScheduledIssue: text("last_scheduled_issue"),
  lastOffsiteTestAt: timestamp("last_offsite_test_at", { withTimezone: true }),
  lastOffsiteTestIssue: text("last_offsite_test_issue"),
  lastFileCheckAt: timestamp("last_file_check_at", { withTimezone: true }),
  lastOffsiteTestProof: text("last_offsite_test_proof"),
  // Raised by migration 0045 when the destination or its use changes.
  offsiteGeneration: bigint("offsite_generation", { mode: "number" }).notNull().default(1),
  // Private: notices a change of the server's storage keys (migration 0050). Never sent out.
  offsiteServerKeys: text("offsite_server_keys"),
  lastFileCheckDigest: text("last_file_check_digest"),
  lastFileCheckCreatedAt: text("last_file_check_created_at"),
});

export const backupSnapshotsTable = pgTable("backup_snapshots", {
  id: serial("id").primaryKey(),
  filename: text("filename").notNull().unique(),
  replicationState: text("replication_state").notNull().default("local"),
  replicationTarget: text("replication_target"),
  replicationAttempts: integer("replication_attempts").notNull().default(0),
  replicationDueAt: timestamp("replication_due_at", { withTimezone: true }),
  replicationIssue: text("replication_issue"),
  replicationProof: text("replication_proof"),
  retentionVerifiedAt: timestamp("retention_verified_at", { withTimezone: true }),
  recoveryDigest: text("recovery_digest"),
  offsiteVersionId: text("offsite_version_id"),
  offsiteObjectKey: text("offsite_object_key"),
  offsiteUploadId: text("offsite_upload_id"),
  offsiteUploadProof: text("offsite_upload_proof"),
  triggerType: text("trigger_type").notNull().default("manual"), // manual | scheduled | pre_upgrade | pre_restore
  encrypted: boolean("encrypted").notNull().default(false),
  byteSize: bigint("byte_size", { mode: "number" }).notNull().default(0),
  checksumSha256: text("checksum_sha256").notNull(),
  appVersion: text("app_version").notNull().default("1.0.0"),
  recordCountsJson: text("record_counts_json").notNull().default("{}"),
  storageTarget: text("storage_target").notNull().default("local"), // local | local_and_offsite
  offsiteSyncedAt: timestamp("offsite_synced_at", { withTimezone: true }),
  status: text("status").notNull().default("completed"),
  createdBy: text("created_by").notNull().default("System"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type BackupSettingsRow = typeof backupSettingsTable.$inferSelect;
export type BackupSnapshotRow = typeof backupSnapshotsTable.$inferSelect;
