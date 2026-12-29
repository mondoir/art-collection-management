-- Counts every change to where copies go or whether they are made, so that
-- going back to an earlier destination does not bring its proof back with it.
ALTER TABLE backup_settings ADD COLUMN IF NOT EXISTS offsite_generation bigint NOT NULL DEFAULT 1;
CREATE OR REPLACE FUNCTION bump_offsite_generation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.offsite_enabled, NEW.offsite_provider, NEW.offsite_endpoint, NEW.offsite_bucket, NEW.offsite_region, NEW.offsite_prefix, NEW.offsite_retention_days, NEW.encryption_enabled)
     IS DISTINCT FROM
     ROW(OLD.offsite_enabled, OLD.offsite_provider, OLD.offsite_endpoint, OLD.offsite_bucket, OLD.offsite_region, OLD.offsite_prefix, OLD.offsite_retention_days, OLD.encryption_enabled)
  THEN
    NEW.offsite_generation := OLD.offsite_generation + 1;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS backup_settings_offsite_generation ON backup_settings;
CREATE TRIGGER backup_settings_offsite_generation BEFORE UPDATE ON backup_settings FOR EACH ROW EXECUTE FUNCTION bump_offsite_generation();
