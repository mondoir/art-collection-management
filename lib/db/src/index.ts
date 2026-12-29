import { collectionAccess } from "./maintenance";
export { MaintenanceBusy, sessionGeneration } from "./maintenance";
import { openPools } from "./pool";
export { LANE_CLIENTS, PoolBusy } from "./pool";

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

const pools = openPools(process.env.DATABASE_URL);
export const pool = pools.pool;
/** Current maintenance phase, read on a client that no request can occupy. */
export async function collectionPhase(): Promise<string> {
  const { rows } = await pools.probe.query<{ phase: string }>(
    "SELECT phase FROM collection_maintenance WHERE id=1 AND deleted_at IS NULL",
  );
  if (!rows[0]) throw new Error("Missing collection maintenance state");
  return rows[0].phase;
}
export const { db, withCollection, withRestore, recoverCollection } =
  collectionAccess(pool);

export * from "./schema";
export { runVersionedMigrations } from "./migrate";
