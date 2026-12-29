-- Off-site proof belongs to the credentials that made it.
-- A keyed commitment to the server's storage keys; a change raises the generation.
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS offsite_server_keys text;
-- What an unfinished copy was started with. It is never continued under anything else.
ALTER TABLE backup_snapshots ADD COLUMN IF NOT EXISTS offsite_upload_proof text;
