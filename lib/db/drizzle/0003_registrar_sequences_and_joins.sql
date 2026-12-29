-- 0003_registrar_sequences_and_joins.sql
-- H1: Advance all registrar number sequences past existing records on upgraded databases.
-- H2: Backfill loan_objects and entry_exit_objects from primary artwork_id and artwork_ids_json.
-- H3/H4/H5: Add user-ID attribution columns for self-approval checks and rejection attribution.

-- 1. H3/H4/H5 schema columns
ALTER TABLE loans
  ADD COLUMN IF NOT EXISTS requested_by TEXT,
  ADD COLUMN IF NOT EXISTS requested_by_user_id INTEGER;

ALTER TABLE acquisitions
  ADD COLUMN IF NOT EXISTS proposed_by_user_id INTEGER,
  ADD COLUMN IF NOT EXISTS approved_by_user_id INTEGER,
  ADD COLUMN IF NOT EXISTS rejected_by TEXT,
  ADD COLUMN IF NOT EXISTS rejected_at TEXT;

ALTER TABLE location_audits
  ADD COLUMN IF NOT EXISTS conducted_by_user_id INTEGER,
  ADD COLUMN IF NOT EXISTS verified_by_user_id INTEGER;

-- 2. H1: Advance all 6 sequences past the highest existing trailing integer so upgraded DBs never collide
DO $$
DECLARE
  v_max BIGINT;
BEGIN
  -- seq_acq_proposal (acquisitions.proposal_number: ACQ-YYYY-N)
  SELECT COALESCE(MAX(NULLIF(regexp_replace(proposal_number, '^.*-', ''), '')::BIGINT), 0)
    INTO v_max
    FROM acquisitions
   WHERE proposal_number ~ '-[0-9]+$';
  IF v_max > 0 THEN
    PERFORM setval('seq_acq_proposal', GREATEST(v_max, (SELECT last_value FROM seq_acq_proposal)), true);
  END IF;

  -- seq_loc_audit (location_audits.audit_number: AUD-YYYY-N)
  SELECT COALESCE(MAX(NULLIF(regexp_replace(audit_number, '^.*-', ''), '')::BIGINT), 0)
    INTO v_max
    FROM location_audits
   WHERE audit_number ~ '-[0-9]+$';
  IF v_max > 0 THEN
    PERFORM setval('seq_loc_audit', GREATEST(v_max, (SELECT last_value FROM seq_loc_audit)), true);
  END IF;

  -- seq_incident (incidents.incident_number: INC-YYYY-N)
  SELECT COALESCE(MAX(NULLIF(regexp_replace(incident_number, '^.*-', ''), '')::BIGINT), 0)
    INTO v_max
    FROM incidents
   WHERE incident_number ~ '-[0-9]+$';
  IF v_max > 0 THEN
    PERFORM setval('seq_incident', GREATEST(v_max, (SELECT last_value FROM seq_incident)), true);
  END IF;

  -- seq_obj_loan (artworks.object_number: L-YYYY-N)
  SELECT COALESCE(MAX(NULLIF(regexp_replace(object_number, '^.*-', ''), '')::BIGINT), 0)
    INTO v_max
    FROM artworks
   WHERE object_number ~ '^L-[0-9]{4}-[0-9]+$';
  IF v_max > 0 THEN
    PERFORM setval('seq_obj_loan', GREATEST(v_max, (SELECT last_value FROM seq_obj_loan)), true);
  END IF;

  -- seq_obj_entry (artworks.object_number: E-YYYY-N)
  SELECT COALESCE(MAX(NULLIF(regexp_replace(object_number, '^.*-', ''), '')::BIGINT), 0)
    INTO v_max
    FROM artworks
   WHERE object_number ~ '^E-[0-9]{4}-[0-9]+$';
  IF v_max > 0 THEN
    PERFORM setval('seq_obj_entry', GREATEST(v_max, (SELECT last_value FROM seq_obj_entry)), true);
  END IF;

  -- seq_obj_temp (artworks.object_number: T-YYYY-N)
  SELECT COALESCE(MAX(NULLIF(regexp_replace(object_number, '^.*-', ''), '')::BIGINT), 0)
    INTO v_max
    FROM artworks
   WHERE object_number ~ '^T-[0-9]{4}-[0-9]+$';
  IF v_max > 0 THEN
    PERFORM setval('seq_obj_temp', GREATEST(v_max, (SELECT last_value FROM seq_obj_temp)), true);
  END IF;
END;
$$;

-- 3. H2: Backfill loan_objects and entry_exit_objects from primary artwork_id and artwork_ids_json
INSERT INTO loan_objects (loan_id, artwork_id)
SELECT l.id, l.artwork_id
  FROM loans l
  JOIN artworks a ON a.id = l.artwork_id
ON CONFLICT DO NOTHING;

INSERT INTO loan_objects (loan_id, artwork_id)
SELECT l.id, elem.val::INTEGER
  FROM loans l,
       LATERAL jsonb_array_elements_text(l.artwork_ids_json::jsonb) AS elem(val)
  JOIN artworks a ON a.id = elem.val::INTEGER
 WHERE l.artwork_ids_json IS NOT NULL
   AND l.artwork_ids_json ~ '^\s*\[[0-9,\s]+\]\s*$'
ON CONFLICT DO NOTHING;

INSERT INTO entry_exit_objects (entry_exit_id, artwork_id)
SELECT e.id, e.artwork_id
  FROM entry_exits e
  JOIN artworks a ON a.id = e.artwork_id
 WHERE e.artwork_id IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO entry_exit_objects (entry_exit_id, artwork_id)
SELECT e.id, elem.val::INTEGER
  FROM entry_exits e,
       LATERAL jsonb_array_elements_text(e.artwork_ids_json::jsonb) AS elem(val)
  JOIN artworks a ON a.id = elem.val::INTEGER
 WHERE e.artwork_ids_json IS NOT NULL
   AND e.artwork_ids_json ~ '^\s*\[[0-9,\s]+\]\s*$'
ON CONFLICT DO NOTHING;
