-- New rows only. Existing organisations keep every value they have.
ALTER TABLE org_settings
  ALTER COLUMN organization_name SET DEFAULT 'My Collection',
  ALTER COLUMN region_country SET DEFAULT '',
  ALTER COLUMN locale SET DEFAULT 'en',
  ALTER COLUMN timezone SET DEFAULT 'UTC',
  ALTER COLUMN tax_label SET DEFAULT 'Tax',
  ALTER COLUMN tax_rate_pct SET DEFAULT 0,
  ALTER COLUMN public_portal_title SET DEFAULT 'Public Collection',
  ALTER COLUMN currency_code SET DEFAULT '',
  ALTER COLUMN currency_symbol SET DEFAULT '';
--> statement-breakpoint
-- A record's currency is always stated by its writer. Omitting it is now an error.
ALTER TABLE artworks ALTER COLUMN valuation_currency DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE valuations ALTER COLUMN currency DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE loans ALTER COLUMN currency DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE conservation_treatments ALTER COLUMN currency DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE insurance_policies ALTER COLUMN currency DROP DEFAULT;
