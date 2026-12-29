-- Results added since 0040 are not changes a person made, so they must not make
-- an open settings form stale.
DROP TRIGGER IF EXISTS mcm_revision ON backup_settings;
--> statement-breakpoint
CREATE TRIGGER mcm_revision BEFORE UPDATE ON backup_settings FOR EACH ROW EXECUTE FUNCTION mcm_bump_revision(
  'updated_at', 'update_manifest_url', 'last_update_check_at', 'last_known_version', 'last_known_release_date', 'last_known_release_notes',
  'last_scheduled_at', 'last_scheduled_issue', 'last_offsite_test_at', 'last_offsite_test_issue', 'last_file_check_at',
  'last_offsite_test_proof', 'last_file_check_digest', 'last_file_check_created_at');
