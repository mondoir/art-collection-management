-- Upgrade monetary columns from single-precision float4 (real) to exact fixed-point NUMERIC(18, 4)
-- so large institutional valuations (e.g. AED 12,345,678.50) and 3-decimal GCC currencies (KWD/BHD/OMR)
-- are stored without binary floating-point rounding.
ALTER TABLE artworks
  ALTER COLUMN valuation_aed TYPE numeric(18, 4) USING round(valuation_aed::numeric, 4);

ALTER TABLE valuations
  ALTER COLUMN amount_aed TYPE numeric(18, 4) USING round(amount_aed::numeric, 4);

ALTER TABLE loans
  ALTER COLUMN insurance_value_aed TYPE numeric(18, 4) USING round(insurance_value_aed::numeric, 4);

