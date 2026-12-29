-- Arrival evidence names an entry receipt that lists the object, whatever wrote
-- it. What cannot be told for certain is left to a registrar, never guessed.
ALTER TABLE movements ADD COLUMN IF NOT EXISTS receipt_review text CHECK (receipt_review IN ('ambiguous'));
ALTER TABLE condition_reports ADD COLUMN IF NOT EXISTS receipt_review text CHECK (receipt_review IN ('ambiguous'));

-- The arrivals a record without a link can belong to: the receipt lists the
-- object, the record is dated within it, and it was either written after the
-- receipt or is the same-day move in from transit.
CREATE OR REPLACE FUNCTION receipt_candidates(object_id integer, on_day text, written timestamptz, from_location integer)
RETURNS integer[] LANGUAGE sql STABLE AS $$
  SELECT coalesce(array_agg(e.id ORDER BY e.id), '{}') FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
  WHERE j.artwork_id = object_id AND e.record_type = 'entry' AND left(on_day, 10) >= e.recorded_date
    AND (e.status IN ('received', 'open') OR e.return_date IS NULL OR left(on_day, 10) <= e.return_date)
    AND (written >= e.created_at OR (left(on_day, 10) = e.recorded_date
      AND EXISTS (SELECT 1 FROM locations f WHERE f.id = from_location AND f.location_type = 'transit')))
$$;

-- For records from before links existed, in an upgrade or an earlier archive.
CREATE OR REPLACE FUNCTION convert_receipt_evidence(movement_ids integer[], report_ids integer[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE movements m SET receipt_id = CASE WHEN cardinality(c.found) = 1 THEN c.found[1] END,
      receipt_review = CASE WHEN cardinality(c.found) > 1 THEN 'ambiguous' END
    FROM (SELECT id, receipt_candidates(artwork_id, moved_at, created_at, from_location_id) AS found FROM movements WHERE id = ANY(movement_ids)) c
    WHERE m.id = c.id;
  UPDATE condition_reports r SET receipt_id = CASE WHEN cardinality(c.found) = 1 THEN c.found[1] END,
      receipt_review = CASE WHEN cardinality(c.found) > 1 THEN 'ambiguous' END
    FROM (SELECT id, receipt_candidates(artwork_id, inspection_date, created_at, NULL) AS found FROM condition_reports WHERE id = ANY(report_ids)) c
    WHERE r.id = c.id;
END $$;

-- Links that cannot be true are removed from view and listed for review.
UPDATE movements m SET receipt_id = NULL, receipt_review = 'ambiguous' WHERE receipt_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
  WHERE e.id = m.receipt_id AND e.record_type = 'entry' AND j.artwork_id = m.artwork_id);
UPDATE condition_reports c SET receipt_id = NULL, receipt_review = 'ambiguous' WHERE receipt_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
  WHERE e.id = c.receipt_id AND e.record_type = 'entry' AND j.artwork_id = c.artwork_id);

-- Migration 0047 attributed older records by time. Redo those with the strict rule.
-- The ledger says which records are older; without one there is nothing to tell by.
DO $$ BEGIN
  IF to_regclass('_mondoir_migrations') IS NOT NULL THEN
    PERFORM convert_receipt_evidence(
      ARRAY(SELECT m.id FROM movements m, _mondoir_migrations g WHERE g.filename = '0047_receipt_evidence.sql' AND m.created_at < g.applied_at),
      ARRAY(SELECT c.id FROM condition_reports c, _mondoir_migrations g WHERE g.filename = '0047_receipt_evidence.sql' AND c.created_at < g.applied_at));
  END IF;
END $$;

-- A record names a member of the receipt (checked at commit, so a restore may
-- write records before members), and that receipt is an arrival.
ALTER TABLE movements DROP CONSTRAINT IF EXISTS movements_receipt_member;
ALTER TABLE movements ADD CONSTRAINT movements_receipt_member FOREIGN KEY (receipt_id, artwork_id)
  REFERENCES entry_exit_objects (entry_exit_id, artwork_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE condition_reports DROP CONSTRAINT IF EXISTS condition_reports_receipt_member;
ALTER TABLE condition_reports ADD CONSTRAINT condition_reports_receipt_member FOREIGN KEY (receipt_id, artwork_id)
  REFERENCES entry_exit_objects (entry_exit_id, artwork_id) DEFERRABLE INITIALLY DEFERRED;
CREATE OR REPLACE FUNCTION receipt_is_arrival() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM entry_exits WHERE id = NEW.receipt_id AND record_type <> 'entry') THEN
    RAISE EXCEPTION 'Evidence can only belong to an entry receipt.' USING ERRCODE = 'MR005';
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS movements_receipt_arrival ON movements;
CREATE CONSTRAINT TRIGGER movements_receipt_arrival AFTER INSERT OR UPDATE OF receipt_id ON movements
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.receipt_id IS NOT NULL) EXECUTE FUNCTION receipt_is_arrival();
DROP TRIGGER IF EXISTS condition_reports_receipt_arrival ON condition_reports;
CREATE CONSTRAINT TRIGGER condition_reports_receipt_arrival AFTER INSERT OR UPDATE OF receipt_id ON condition_reports
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.receipt_id IS NOT NULL) EXECUTE FUNCTION receipt_is_arrival();

-- One object is on at most one open arrival, whichever screen records it.
CREATE OR REPLACE FUNCTION one_open_arrival() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE other text;
BEGIN
  IF current_setting('mcm.restoring', true) = 'on' OR NOT EXISTS (
    SELECT 1 FROM entry_exits WHERE id = NEW.entry_exit_id AND record_type = 'entry' AND status IN ('received', 'open')) THEN RETURN NEW; END IF;
  PERFORM 1 FROM artworks WHERE id = NEW.artwork_id FOR NO KEY UPDATE;
  SELECT e.reference_number INTO other FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
    WHERE j.artwork_id = NEW.artwork_id AND e.id <> NEW.entry_exit_id AND e.record_type = 'entry' AND e.status IN ('received', 'open') LIMIT 1;
  IF other IS NOT NULL THEN
    RAISE EXCEPTION 'An object is still on the open entry receipt %. Complete that receipt first.', other USING ERRCODE = 'MR004';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS entry_exit_objects_one_open ON entry_exit_objects;
CREATE TRIGGER entry_exit_objects_one_open BEFORE INSERT ON entry_exit_objects FOR EACH ROW EXECUTE FUNCTION one_open_arrival();

-- Writing a record: it goes to the one open arrival. Two (earlier data) are not
-- chosen between. A restore writes exactly what the archive holds.
CREATE OR REPLACE FUNCTION open_receipt(object_id integer, on_day text) RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN count(*) = 1 THEN min(e.id) END FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
  WHERE j.artwork_id = object_id AND e.record_type = 'entry' AND e.status IN ('received', 'open') AND left(on_day, 10) >= e.recorded_date
$$;
CREATE OR REPLACE FUNCTION stamp_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('mcm.restoring', true) = 'on' THEN RETURN NEW; END IF;
  NEW.receipt_id := coalesce(NEW.receipt_id, open_receipt(NEW.artwork_id, NEW.moved_at));
  IF NEW.receipt_id IS NULL AND (SELECT count(*) FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
    WHERE j.artwork_id = NEW.artwork_id AND e.record_type = 'entry' AND e.status IN ('received', 'open')) > 1 THEN NEW.receipt_review := 'ambiguous'; END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION stamp_condition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('mcm.restoring', true) = 'on' THEN RETURN NEW; END IF;
  NEW.receipt_id := coalesce(NEW.receipt_id, open_receipt(NEW.artwork_id, NEW.inspection_date));
  IF NEW.receipt_id IS NULL AND (SELECT count(*) FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
    WHERE j.artwork_id = NEW.artwork_id AND e.record_type = 'entry' AND e.status IN ('received', 'open')) > 1 THEN NEW.receipt_review := 'ambiguous'; END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION claim_receipt_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r entry_exits%ROWTYPE;
BEGIN
  IF current_setting('mcm.restoring', true) = 'on' THEN RETURN NEW; END IF;
  SELECT * INTO r FROM entry_exits WHERE id = NEW.entry_exit_id AND record_type = 'entry' AND status IN ('received', 'open');
  IF NOT FOUND THEN RETURN NEW; END IF;
  -- Only what was written together with the receipt, or the same-day move in from transit.
  UPDATE movements m SET receipt_id = r.id
    WHERE m.artwork_id = NEW.artwork_id AND m.receipt_id IS NULL AND m.receipt_review IS NULL AND left(m.moved_at, 10) >= r.recorded_date
      AND (m.created_at >= r.created_at OR (left(m.moved_at, 10) = r.recorded_date
        AND EXISTS (SELECT 1 FROM locations f WHERE f.id = m.from_location_id AND f.location_type = 'transit')
        AND m.created_at > coalesce((SELECT max(p.created_at) FROM entry_exits p JOIN entry_exit_objects pj ON pj.entry_exit_id = p.id
          WHERE pj.artwork_id = NEW.artwork_id AND p.record_type = 'entry' AND p.id < r.id), '-infinity')));
  UPDATE condition_reports c SET receipt_id = r.id
    WHERE c.artwork_id = NEW.artwork_id AND c.receipt_id IS NULL AND c.receipt_review IS NULL AND c.created_at >= r.created_at AND c.inspection_date >= r.recorded_date;
  RETURN NEW;
END $$;
