-- 0004_phase1_core_integrity.sql
-- F01: Frozen expected/found/unexpected object snapshots and authenticated verification timestamp on location_audits.
-- F02: Auditable external document reference (title_document_ref) on acquisitions.
-- F15: Idempotent unique index on checklist_progress scoped by (workflow_key, artwork_id, step_key).

ALTER TABLE location_audits
  ADD COLUMN IF NOT EXISTS expected_artwork_ids_json TEXT,
  ADD COLUMN IF NOT EXISTS found_artwork_ids_json TEXT,
  ADD COLUMN IF NOT EXISTS unexpected_artwork_ids_json TEXT,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

ALTER TABLE acquisitions
  ADD COLUMN IF NOT EXISTS title_document_ref TEXT;

-- Remove any duplicate checklist rows before adding the unique index
DELETE FROM checklist_progress a
 USING checklist_progress b
 WHERE a.id > b.id
   AND a.workflow_key = b.workflow_key
   AND COALESCE(a.artwork_id, 0) = COALESCE(b.artwork_id, 0)
   AND a.step_key = b.step_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_checklist_progress_scope
  ON checklist_progress (workflow_key, COALESCE(artwork_id, 0), step_key);
