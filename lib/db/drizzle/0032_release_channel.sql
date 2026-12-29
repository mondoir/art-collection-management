-- Release metadata belongs to its source. The installation and host version
-- floor are separate records and must never be reconstructed from this cache.
ALTER TABLE backup_settings ALTER COLUMN update_manifest_url
  SET DEFAULT 'https://api.github.com/repos/mondoir/art-collection-management/releases/latest';
--> statement-breakpoint
UPDATE backup_settings
SET update_manifest_url = DEFAULT,
    last_update_check_at = NULL,
    last_known_version = NULL,
    last_known_release_date = NULL,
    last_known_release_notes = NULL,
    updated_at = now()
WHERE update_manifest_url IS DISTINCT FROM 'https://api.github.com/repos/mondoir/art-collection-management/releases/latest';
