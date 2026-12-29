-- A revision rises whenever something a person can edit changes, so that a
-- stale editor is told instead of overwriting. Custody moves and other fields
-- the edit forms cannot write do not count.
ALTER TABLE artworks ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE org_settings ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mcm_bump_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - TG_ARGV - 'revision') IS DISTINCT FROM (to_jsonb(OLD) - TG_ARGV - 'revision') THEN
    NEW.revision := OLD.revision + 1;
  ELSE
    NEW.revision := OLD.revision;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_revision ON artworks;
--> statement-breakpoint
CREATE TRIGGER mcm_revision BEFORE UPDATE ON artworks FOR EACH ROW EXECUTE FUNCTION mcm_bump_revision(
  'updated_at', 'current_location_id', 'status', 'legal_status', 'inventory_verified', 'last_inventory_date', 'accession_number', 'is_published');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_revision ON org_settings;
--> statement-breakpoint
CREATE TRIGGER mcm_revision BEFORE UPDATE ON org_settings FOR EACH ROW EXECUTE FUNCTION mcm_bump_revision(
  'updated_at', 'translation_overrides', 'onboarding_completed', 'onboarding_completed_at');
