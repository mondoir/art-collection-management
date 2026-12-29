-- Local ownership ledger, intentionally outside the portable collection archive.
CREATE TABLE IF NOT EXISTS file_publication (
  id uuid PRIMARY KEY,
  bucket text NOT NULL CHECK (bucket IN ('media','documents')),
  name text NOT NULL CHECK (name NOT IN ('','.','..') AND name !~ '/'),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  published boolean NOT NULL DEFAULT false,
  settled boolean NOT NULL DEFAULT false,
  quarantined_at timestamptz,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE(bucket,name)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS file_quarantine ON file_publication(quarantined_at,id) WHERE deleted_at IS NULL;
--> statement-breakpoint
-- Restart the grace period even if a reference reappears and disappears between scans.
CREATE FUNCTION reset_file_hold() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='document_assets' THEN
    UPDATE file_publication SET quarantined_at=NULL,approved_at=NULL,updated_at=now()
    WHERE bucket='documents' AND name=regexp_replace(NEW.storage_path,'^.*/','')
      AND deleted_at IS NULL AND quarantined_at IS NOT NULL;
  ELSE
    UPDATE file_publication SET quarantined_at=NULL,approved_at=NULL,updated_at=now()
    WHERE bucket='media' AND name IN (regexp_replace(NEW.display_path,'^.*/',''),regexp_replace(NEW.thumb_path,'^.*/',''))
      AND deleted_at IS NULL AND quarantined_at IS NOT NULL;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER reset_media_hold AFTER INSERT OR UPDATE OF display_path,thumb_path ON media_assets
FOR EACH ROW EXECUTE FUNCTION reset_file_hold();
--> statement-breakpoint
CREATE TRIGGER reset_document_hold AFTER INSERT OR UPDATE OF storage_path ON document_assets
FOR EACH ROW EXECUTE FUNCTION reset_file_hold();
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS file_document_reference ON document_assets(regexp_replace(storage_path,'^.*/',''));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS file_display_reference ON media_assets(regexp_replace(display_path,'^.*/',''));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS file_thumb_reference ON media_assets(regexp_replace(thumb_path,'^.*/',''));
