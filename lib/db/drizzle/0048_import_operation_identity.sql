-- An import reference belongs to one person and one collection. Restoring a
-- backup replaces users and batches and reuses their numbers, so neither number
-- may decide what an earlier reference means.
ALTER TABLE org_users ADD COLUMN IF NOT EXISTS identity uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS org_users_identity_unique ON org_users (identity);
ALTER TABLE import_operations ADD COLUMN IF NOT EXISTS actor_identity uuid;
ALTER TABLE import_operations ADD COLUMN IF NOT EXISTS collection_generation integer;
ALTER TABLE import_operations ADD COLUMN IF NOT EXISTS invalidated_at timestamptz;
UPDATE import_operations SET collection_generation = m.generation
  FROM collection_maintenance m WHERE m.id = 1 AND collection_generation IS NULL;
-- Rows written before this change: a restore recorded since then makes them history.
UPDATE import_operations o SET invalidated_at = now()
  WHERE invalidated_at IS NULL AND EXISTS (
    SELECT 1 FROM audit_logs a
    WHERE a.action IN ('BACKUP_RESTORED', 'DISASTER_RECOVERY_RESTORED') AND a.created_at >= o.created_at);
-- Only a user who already existed, with no restore in between, is taken to be the author.
UPDATE import_operations o SET actor_identity = u.identity
  FROM org_users u
  WHERE u.id = o.user_id AND u.created_at <= o.created_at AND o.invalidated_at IS NULL AND o.actor_identity IS NULL;
