-- Date fields are text. Reject days that do not exist on every path that writes them.
-- Values already stored are left as they are and listed for correction.
CREATE OR REPLACE FUNCTION mcm_is_date(value text, timed boolean) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF value !~ '^\d{4}-\d{2}-\d{2}' OR (length(value) > 10 AND (NOT timed OR value !~ '^.{10}[T ]')) THEN
    RETURN false;
  END IF;
  PERFORM left(value, 10)::date;
  IF length(value) > 10 THEN PERFORM value::timestamptz; END IF;
  RETURN true;
EXCEPTION WHEN data_exception THEN
  RETURN false;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION mcm_check_dates() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  spec text; col text; value text;
BEGIN
  -- A restore reproduces history exactly, including values needing correction.
  IF current_setting('mcm.restoring', true) = 'on' THEN RETURN NEW; END IF;
  FOREACH spec IN ARRAY TG_ARGV LOOP
    col := split_part(spec, ':', 1);
    value := to_jsonb(NEW) ->> col;
    CONTINUE WHEN value IS NULL;
    CONTINUE WHEN TG_OP = 'UPDATE' AND value IS NOT DISTINCT FROM (to_jsonb(OLD) ->> col);
    IF value = '' AND split_part(spec, ':', 3) = 'optional' THEN
      NEW := jsonb_populate_record(NEW, jsonb_build_object(col, NULL));
    ELSIF NOT mcm_is_date(value, split_part(spec, ':', 2) = 'timed') THEN
      RAISE EXCEPTION USING ERRCODE = 'MC004', MESSAGE = format('%s is not a real calendar date.', col), COLUMN = col;
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON artworks;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON artworks FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('acquisition_date:date:optional', 'last_inventory_date:date:optional', 'rights_expiry_date:date:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON condition_reports;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON condition_reports FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('inspection_date:date:required', 'next_check_due:date:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON entry_exits;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON entry_exits FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('recorded_date:date:required', 'return_date:date:optional', 'signed_at:timed:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON valuations;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON valuations FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('valuation_date:date:required', 'renewal_due_date:date:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON loans;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON loans FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('start_date:date:required', 'end_date:date:required', 'approved_at:timed:optional', 'agreement_signed_at:timed:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON collection_uses;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON collection_uses FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('start_date:date:required', 'end_date:date:required');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON collection_reviews;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON collection_reviews FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('review_date:date:required', 'due_date:date:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON conservation_treatments;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON conservation_treatments FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('start_date:date:optional', 'completion_date:date:optional', 'next_review_date:date:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON insurance_policies;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON insurance_policies FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('start_date:date:required', 'end_date:date:required');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON emergency_plans;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON emergency_plans FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('last_drill_date:date:optional', 'next_review_date:date:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON reproduction_records;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON reproduction_records FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('creation_date:date:required', 'expiry_date:date:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON acquisitions;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON acquisitions FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('approval_date:date:optional', 'title_transfer_date:date:optional', 'rejected_at:timed:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON location_audits;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON location_audits FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('audit_date:date:required');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON documentation_plans;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON documentation_plans FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('target_date:date:optional', 'last_review_date:date:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON incidents;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON incidents FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('discovered_date:date:required', 'owner_notified_at:timed:optional');
--> statement-breakpoint
DROP TRIGGER IF EXISTS mcm_dates ON movements;
--> statement-breakpoint
CREATE TRIGGER mcm_dates BEFORE INSERT OR UPDATE ON movements FOR EACH ROW EXECUTE FUNCTION mcm_check_dates('planned_return_date:date:optional', 'moved_at:timed:required');
