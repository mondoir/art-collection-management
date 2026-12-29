-- Which arrival a condition report or a placement belongs to is written down
-- when it is recorded, instead of being worked out from times later.
ALTER TABLE movements ADD COLUMN IF NOT EXISTS receipt_id integer;
ALTER TABLE condition_reports ADD COLUMN IF NOT EXISTS receipt_id integer;
CREATE INDEX IF NOT EXISTS idx_movements_receipt ON movements (receipt_id, artwork_id);
CREATE INDEX IF NOT EXISTS idx_condition_reports_receipt ON condition_reports (receipt_id, artwork_id);

-- The newest open entry receipt that holds the object on the day of the record.
CREATE OR REPLACE FUNCTION open_receipt(object_id integer, on_day text) RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT e.id FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
  WHERE j.artwork_id = object_id AND e.record_type = 'entry' AND e.status IN ('received', 'open') AND left(on_day, 10) >= e.recorded_date
  ORDER BY e.id DESC LIMIT 1
$$;
CREATE OR REPLACE FUNCTION stamp_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.receipt_id := coalesce(NEW.receipt_id, open_receipt(NEW.artwork_id, NEW.moved_at));
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION stamp_condition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.receipt_id := coalesce(NEW.receipt_id, open_receipt(NEW.artwork_id, NEW.inspection_date));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS movements_receipt ON movements;
CREATE TRIGGER movements_receipt BEFORE INSERT ON movements FOR EACH ROW EXECUTE FUNCTION stamp_movement();
DROP TRIGGER IF EXISTS condition_reports_receipt ON condition_reports;
CREATE TRIGGER condition_reports_receipt BEFORE INSERT ON condition_reports FOR EACH ROW EXECUTE FUNCTION stamp_condition();

-- Records written before their receipt lists the object: the move in from
-- transit on the same day, and rows that a restore adds before the members.
CREATE OR REPLACE FUNCTION claim_receipt_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r entry_exits%ROWTYPE;
BEGIN
  SELECT * INTO r FROM entry_exits WHERE id = NEW.entry_exit_id AND record_type = 'entry' AND status IN ('received', 'open');
  IF NOT FOUND THEN RETURN NEW; END IF;
  UPDATE movements m SET receipt_id = r.id
    WHERE m.artwork_id = NEW.artwork_id AND m.receipt_id IS NULL AND left(m.moved_at, 10) >= r.recorded_date
      AND (m.created_at >= r.created_at OR (left(m.moved_at, 10) = r.recorded_date
        AND EXISTS (SELECT 1 FROM locations f WHERE f.id = m.from_location_id AND f.location_type = 'transit')
        AND m.created_at > coalesce((SELECT max(p.created_at) FROM entry_exits p JOIN entry_exit_objects pj ON pj.entry_exit_id = p.id
          WHERE pj.artwork_id = NEW.artwork_id AND p.record_type = 'entry' AND p.id < r.id), '-infinity')));
  UPDATE condition_reports c SET receipt_id = r.id
    WHERE c.artwork_id = NEW.artwork_id AND c.receipt_id IS NULL AND c.created_at >= r.created_at AND c.inspection_date >= r.recorded_date;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS entry_exit_objects_evidence ON entry_exit_objects;
CREATE TRIGGER entry_exit_objects_evidence AFTER INSERT ON entry_exit_objects FOR EACH ROW EXECUTE FUNCTION claim_receipt_evidence();

-- Existing data: every receipt lists all its members, then each record goes to
-- the latest arrival recorded before it.
INSERT INTO entry_exit_objects (entry_exit_id, artwork_id)
  SELECT e.id, w.artwork_id FROM entry_exits e
  CROSS JOIN LATERAL (
    SELECT e.artwork_id
    UNION SELECT v::int FROM jsonb_array_elements_text(coalesce(nullif(e.artwork_ids_json, ''), '[]')::jsonb) v
  ) w(artwork_id)
  WHERE e.record_type = 'entry' AND EXISTS (SELECT 1 FROM artworks a WHERE a.id = w.artwork_id)
    AND NOT EXISTS (SELECT 1 FROM entry_exit_objects j WHERE j.entry_exit_id = e.id AND j.artwork_id = w.artwork_id);
UPDATE movements m SET receipt_id = (
  SELECT e.id FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
  WHERE j.artwork_id = m.artwork_id AND e.record_type = 'entry' AND left(m.moved_at, 10) >= e.recorded_date
    AND (m.created_at >= e.created_at OR (left(m.moved_at, 10) = e.recorded_date
      AND EXISTS (SELECT 1 FROM locations f WHERE f.id = m.from_location_id AND f.location_type = 'transit')))
  ORDER BY e.id DESC LIMIT 1
) WHERE m.receipt_id IS NULL;
UPDATE condition_reports c SET receipt_id = (
  SELECT e.id FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
  WHERE j.artwork_id = c.artwork_id AND e.record_type = 'entry' AND c.created_at >= e.created_at AND c.inspection_date >= e.recorded_date
  ORDER BY e.id DESC LIMIT 1
) WHERE c.receipt_id IS NULL;
