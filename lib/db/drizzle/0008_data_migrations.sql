CREATE SEQUENCE IF NOT EXISTS seq_migration_batch START 1;

CREATE TABLE IF NOT EXISTS migration_batches (
  id SERIAL PRIMARY KEY,
  batch_code TEXT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL,
  source_system TEXT NOT NULL DEFAULT 'generic_spreadsheet',
  source_filename TEXT NOT NULL,
  source_sha256 TEXT NOT NULL,
  duplicate_policy TEXT NOT NULL DEFAULT 'fail',
  total_rows INTEGER NOT NULL DEFAULT 0,
  created_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  imported_ids_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'committed',
  imported_by TEXT NOT NULL,
  imported_by_user_id INTEGER,
  rolled_back_by TEXT,
  rolled_back_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_migration_batches_entity_status ON migration_batches(entity_type, status);
