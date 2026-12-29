-- Add per-record ISO 4217 currency columns for international collections
ALTER TABLE "artworks" ADD COLUMN IF NOT EXISTS "valuation_currency" text NOT NULL DEFAULT 'AED';
ALTER TABLE "valuations" ADD COLUMN IF NOT EXISTS "currency" text NOT NULL DEFAULT 'AED';
ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "currency" text NOT NULL DEFAULT 'AED';

-- Backfill existing records from the organization's configured currency if set
DO $$
DECLARE
  org_curr text;
BEGIN
  SELECT currency_code INTO org_curr FROM org_settings ORDER BY id ASC LIMIT 1;
  IF org_curr IS NOT NULL AND length(trim(org_curr)) = 3 THEN
    org_curr := upper(trim(org_curr));
    UPDATE artworks SET valuation_currency = org_curr WHERE valuation_currency = 'AED' AND org_curr <> 'AED';
    UPDATE valuations SET currency = org_curr WHERE currency = 'AED' AND org_curr <> 'AED';
    UPDATE loans SET currency = org_curr WHERE currency = 'AED' AND org_curr <> 'AED';
  END IF;
END $$;
