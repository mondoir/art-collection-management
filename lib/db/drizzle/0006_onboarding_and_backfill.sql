-- Migration 0006: First-time institutional onboarding state + quoted legacy ID backfill (J6)

ALTER TABLE "org_settings"
  ADD COLUMN IF NOT EXISTS "institution_type" text NOT NULL DEFAULT 'museum',
  ADD COLUMN IF NOT EXISTS "onboarding_completed" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "onboarding_completed_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "onboarding_completed_by" text;

-- Existing databases that already contain locations or artworks have already been initialized;
-- brand-new installations start with onboarding_completed = false so the guided onboarding wizard runs.
UPDATE "org_settings"
SET "onboarding_completed" = true,
    "onboarding_completed_at" = COALESCE("onboarding_completed_at", now())
WHERE "onboarding_completed" = false
  AND (
    EXISTS (SELECT 1 FROM "artworks" LIMIT 1)
    OR EXISTS (SELECT 1 FROM "locations" LIMIT 1)
  );

-- J6 & K17: Safe backfill of quoted/numeric artwork IDs (e.g. ["7", 8]) from legacy artwork_ids_json.
-- Uses a safe PL/pgSQL helper with EXCEPTION handling and 1..9 digit guard so malformed JSON or >32-bit ints never abort startup.
CREATE OR REPLACE FUNCTION "_mondoir_safe_parse_int_ids"(raw_json text) RETURNS integer[] AS $$
DECLARE
  arr jsonb;
  elem jsonb;
  txt text;
  out_ids integer[] := ARRAY[]::integer[];
BEGIN
  IF raw_json IS NULL OR btrim(raw_json) = '' THEN
    RETURN out_ids;
  END IF;
  BEGIN
    arr := raw_json::jsonb;
  EXCEPTION WHEN others THEN
    RETURN out_ids;
  END;
  IF jsonb_typeof(arr) <> 'array' THEN
    RETURN out_ids;
  END IF;
  FOR elem IN SELECT * FROM jsonb_array_elements(arr) LOOP
    txt := trim(both '"' from elem::text);
    IF txt ~ '^[0-9]{1,9}$' THEN
      out_ids := array_append(out_ids, txt::integer);
    END IF;
  END LOOP;
  RETURN out_ids;
END;
$$ LANGUAGE plpgsql;

INSERT INTO "loan_objects" ("loan_id", "artwork_id")
SELECT l."id", aid
FROM "loans" l,
     LATERAL unnest("_mondoir_safe_parse_int_ids"(l."artwork_ids_json")) AS aid
WHERE EXISTS (SELECT 1 FROM "artworks" a WHERE a."id" = aid)
ON CONFLICT DO NOTHING;

INSERT INTO "entry_exit_objects" ("entry_exit_id", "artwork_id")
SELECT e."id", aid
FROM "entry_exits" e,
     LATERAL unnest("_mondoir_safe_parse_int_ids"(e."artwork_ids_json")) AS aid
WHERE EXISTS (SELECT 1 FROM "artworks" a WHERE a."id" = aid)
ON CONFLICT DO NOTHING;

DROP FUNCTION IF EXISTS "_mondoir_safe_parse_int_ids"(text);
