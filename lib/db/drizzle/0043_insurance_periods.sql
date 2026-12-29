-- Earlier periods and corrected terms of a policy are kept with the policy.
-- A revision tells a stale editor instead of letting one overwrite another.
ALTER TABLE insurance_policies ADD COLUMN IF NOT EXISTS period_history text NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE insurance_policies ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_revision ON insurance_policies;
--> statement-breakpoint
CREATE TRIGGER mcm_revision BEFORE UPDATE ON insurance_policies FOR EACH ROW EXECUTE FUNCTION mcm_bump_revision('updated_at');
