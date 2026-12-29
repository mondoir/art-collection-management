-- Off-site proof belongs to one exact configuration, and a file check names its file.
-- Proofs recorded earlier cannot be attributed, so they are not carried forward.
ALTER TABLE integration_settings DROP CONSTRAINT IF EXISTS integration_settings_name_check;
ALTER TABLE integration_settings ADD CONSTRAINT integration_settings_name_check CHECK (name IN ('smtp', 's3', 'origin', 'recovery'));
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_offsite_test_proof text;
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_file_check_digest text;
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS last_file_check_created_at text;
ALTER TABLE backup_snapshots ADD COLUMN IF NOT EXISTS replication_proof text;
