ALTER TABLE collection_maintenance ADD COLUMN installation_id uuid NOT NULL DEFAULT gen_random_uuid();
--> statement-breakpoint
ALTER TABLE backup_snapshots ADD COLUMN recovery_digest text;
--> statement-breakpoint
CREATE INDEX backup_recovery_digest ON backup_snapshots (recovery_digest) WHERE recovery_digest IS NOT NULL;
