import pg from "pg";

/**
 * Database clients per process. Each kind of request has its own share, so
 * transfers, sign-ins or a recovery cannot take the clients that staff need.
 */
export const LANE_CLIENTS = {
  interactive: 5,
  bulk: 5,
  credentials: 2,
  recovery: 1,
} as const;
/** The scheduler and startup work. */
const BACKGROUND = 1;
const total = Object.values(LANE_CLIENTS).reduce((a, b) => a + b, BACKGROUND);
const ACQUIRE_MS = 10_000;
const PROBE_MS = 2_000;

export class PoolBusy extends Error {}
export function openPools(connectionString: string) {
  const pool = new pg.Pool({
    connectionString,
    max: total,
    connectionTimeoutMillis: ACQUIRE_MS,
  });
  // Outside the budget above, so a full pool cannot look like a dead database.
  const probe = new pg.Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: PROBE_MS,
    query_timeout: PROBE_MS,
    statement_timeout: PROBE_MS,
    allowExitOnIdle: true,
  });
  // Without a listener a broken idle client ends the process.
  for (const each of [pool, probe])
    each.on("error", (error) => {
      console.error(
        JSON.stringify({ level: "error", msg: "Idle database client closed", error: error.message }),
      );
    });
  return { pool, probe };
}
export async function acquire(pool: pg.Pool) {
  try {
    return await pool.connect();
  } catch (error) {
    // node-postgres has no code for its own acquisition timeout.
    if (error instanceof Error && /timeout exceeded when trying to connect/.test(error.message))
      throw new PoolBusy("No database client is available.");
    throw error;
  }
}
