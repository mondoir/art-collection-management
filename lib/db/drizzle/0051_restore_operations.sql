-- What became of each restore request. It is not part of the collection: no
-- restore replaces it, and backups do not carry it.
CREATE TABLE IF NOT EXISTS restore_operations (
  id uuid PRIMARY KEY,
  requested_by uuid NOT NULL,
  requested_by_name text NOT NULL,
  state text NOT NULL DEFAULT 'running' CHECK (state IN ('running', 'committed', 'unchanged')),
  archive_sha256 text,
  generation integer NOT NULL,
  safety_snapshot text,
  message text,
  code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
