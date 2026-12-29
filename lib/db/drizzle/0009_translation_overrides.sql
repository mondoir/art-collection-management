-- Add institutional custom translation overrides JSONB column on org_settings
ALTER TABLE org_settings
  ADD COLUMN IF NOT EXISTS translation_overrides jsonb NOT NULL DEFAULT '{}'::jsonb;
