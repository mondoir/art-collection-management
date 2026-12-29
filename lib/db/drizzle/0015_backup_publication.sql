-- Do not guess which historical duplicate owns the bytes. Abort the transaction.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM backup_snapshots GROUP BY filename HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Duplicate backup filenames: preserve all files and reconcile metadata before migration';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE backup_snapshots ADD CONSTRAINT backup_snapshots_filename_unique UNIQUE(filename);
--> statement-breakpoint
ALTER TABLE backup_snapshots ADD COLUMN offsite_version_id text, ADD COLUMN offsite_object_key text;
