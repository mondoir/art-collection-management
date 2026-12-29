-- MCM-073-03: Uniform NUMERIC(18,4) monetary precision across institutional registers
-- Supports 3-decimal ISO currencies (KWD, BHD, OMR) and exact 4-decimal valuation/policy amounts.
ALTER TABLE "conservation_treatments"
  ALTER COLUMN "cost_amount" TYPE numeric(18, 4);

ALTER TABLE "insurance_policies"
  ALTER COLUMN "coverage_amount" TYPE numeric(18, 4),
  ALTER COLUMN "deductible_amount" TYPE numeric(18, 4);
