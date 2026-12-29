-- Executed by psql with ON_ERROR_STOP and a single transaction. The lock IDs
-- are shared with lib/db/src/maintenance.ts. Never displace a restore owner.
SET LOCAL lock_timeout='5s';
\if :acquire
UPDATE collection_maintenance SET phase='upgrade', owner=:'lease', updated_at=now()
 WHERE id=1 AND deleted_at IS NULL AND phase='idle'
 AND pg_try_advisory_xact_lock(8842300) AND pg_try_advisory_xact_lock(8842301)
 RETURNING 'held';
\else
UPDATE collection_maintenance SET phase='idle',owner=NULL,updated_at=now()
 WHERE id=1 AND phase='upgrade' AND owner=:'lease';
SELECT phase FROM collection_maintenance WHERE id=1 AND deleted_at IS NULL;
\endif
