-- One row per confirmed import, written before any work, so that what became
-- of it can always be answered and a stopped import can never run later.
CREATE TABLE IF NOT EXISTS import_operations (
  id uuid PRIMARY KEY,
  user_id integer NOT NULL,
  fingerprint text NOT NULL,
  filename text NOT NULL,
  state text NOT NULL CHECK (state IN ('running', 'committed', 'failed', 'cancelled')),
  batch_id integer,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
