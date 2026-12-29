-- The revision of the backup policy rises only when a person changes it. Update
-- checks and run results no longer make an open settings form stale.
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_scheduled_at timestamptz;
--> statement-breakpoint
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_scheduled_issue text;
--> statement-breakpoint
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_offsite_test_at timestamptz;
--> statement-breakpoint
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_offsite_test_issue text;
--> statement-breakpoint
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_file_check_at timestamptz;
--> statement-breakpoint
-- New installations only. Existing rows keep their region and prefix.
ALTER TABLE backup_settings ALTER COLUMN offsite_region SET DEFAULT 'us-east-1';
--> statement-breakpoint
ALTER TABLE backup_settings ALTER COLUMN offsite_prefix SET DEFAULT 'mondoir-backups/';
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_revision ON backup_settings;
--> statement-breakpoint
CREATE TRIGGER mcm_revision BEFORE UPDATE ON backup_settings FOR EACH ROW EXECUTE FUNCTION mcm_bump_revision(
  'updated_at', 'update_manifest_url', 'last_update_check_at', 'last_known_version', 'last_known_release_date', 'last_known_release_notes',
  'last_scheduled_at', 'last_scheduled_issue', 'last_offsite_test_at', 'last_offsite_test_issue', 'last_file_check_at');
