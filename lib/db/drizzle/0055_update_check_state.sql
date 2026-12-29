-- An attempted update check is not a verified one. What was verified, and why
-- the last attempt failed, are kept apart so that a failure erases nothing.
-- Versions remembered before this have no verification and are forgotten.
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_verified_check_at timestamptz;
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_check_failure text;
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_known_security boolean NOT NULL DEFAULT false;
UPDATE backup_settings SET last_known_version = NULL, last_known_release_date = NULL, last_known_release_notes = NULL;
