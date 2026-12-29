ALTER TABLE backup_snapshots
  ADD COLUMN replication_state text NOT NULL DEFAULT 'local',
  ADD COLUMN replication_target text,
  ADD COLUMN replication_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN replication_due_at timestamptz,
  ADD COLUMN replication_issue text,
  ADD COLUMN retention_verified_at timestamptz;
--> statement-breakpoint
UPDATE backup_snapshots SET replication_state='unverified' WHERE offsite_synced_at IS NOT NULL;
--> statement-breakpoint
CREATE INDEX backup_retry_due ON backup_snapshots(replication_due_at,id) WHERE replication_state='pending';
