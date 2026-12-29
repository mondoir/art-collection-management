-- A complete backup can be larger than 2 GiB, the limit of an integer column.
ALTER TABLE backup_snapshots ALTER COLUMN byte_size TYPE bigint;
-- A copy to the off-site store that is sent in parts continues after an interruption.
ALTER TABLE backup_snapshots ADD COLUMN offsite_upload_id text;
