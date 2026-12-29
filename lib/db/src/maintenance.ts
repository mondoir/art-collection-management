import { leasedClient } from "./leased-client";
import { acquire } from "./pool";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool, PoolClient } from "pg";
import * as schema from "./schema";

// Protocol shared with the host updater. Admission and leadership are distinct:
// the leader closes admission durably before waiting for older requests to drain.
const LEADER = 8842300;
const WORK = 8842301;
const SINGLETON = 1;
const DRAIN_TIMEOUT = "30s";
export class MaintenanceBusy extends Error {
  constructor() {
    super("Collection maintenance in progress. Retry after maintenance.");
  }
}
type State = typeof schema.maintenanceTable.$inferSelect;
const scopedDb = (client: PoolClient) => drizzle(client, { schema });
export interface LeaseOptions {
  /** Cancels the wait, and discards the connection of work that started. */
  signal?: AbortSignal;
  /** Limit for one statement. None by default: recovery can be long. */
  statementMs?: number;
}
interface Lease {
  client: PoolClient;
  database: ReturnType<typeof scopedDb>;
  generation: number;
  owner?: string;
  closed: boolean;
  failed: boolean;
  restore?: Promise<unknown>;
}
const leases = new AsyncLocalStorage<Lease>();
export function sessionGeneration() {
  const lease = leases.getStore();
  if (!lease || lease.closed || lease.failed) throw new MaintenanceBusy();
  return lease.generation;
}
async function readState(client: PoolClient) {
  const { rows } = await client.query<State>(
    "SELECT phase,owner,generation,files FROM collection_maintenance WHERE id=$1 AND deleted_at IS NULL",
    [SINGLETON],
  );
  if (!rows[0]) throw new Error("Missing collection maintenance state");
  return rows[0];
}
async function limitStatements(client: PoolClient, ms: number) {
  await client.query("SELECT set_config('statement_timeout',$1,false)", [
    String(ms),
  ]);
}
async function tryLock(client: PoolClient, shared: boolean) {
  const result = await client.query<{ ok: boolean }>(
    shared
      ? "SELECT pg_try_advisory_lock_shared($1) AS ok"
      : "SELECT pg_try_advisory_lock($1) AS ok",
    [shared ? WORK : LEADER],
  );
  if (!result.rows[0]?.ok) throw new MaintenanceBusy();
}
async function drain(client: PoolClient) {
  await client.query("SELECT set_config('lock_timeout',$1,false)", [
    DRAIN_TIMEOUT,
  ]);
  try {
    await client.query("SELECT pg_advisory_lock($1)", [WORK]);
  } finally {
    await client.query("RESET lock_timeout");
  }
}
async function clear(client: PoolClient, owner: string) {
  const result = await client.query(
    "UPDATE collection_maintenance SET phase='idle',owner=NULL,files=NULL,updated_at=now() WHERE id=$1 AND owner=$2 AND phase IN ('draining','restoring','committed')",
    [SINGLETON, owner],
  );
  if (result.rowCount !== 1) throw new Error("Maintenance ownership changed");
}
/**
 * The leader still holds its request lease, which ends after its reply. Without
 * this, a client that reads "restored" could still be refused as busy.
 */
async function reopen(client: PoolClient) {
  await client.query("SELECT pg_advisory_unlock($1),pg_advisory_unlock($2)", [
    WORK,
    LEADER,
  ]);
}

export function collectionAccess(pool: Pool) {
  const base = drizzle(pool, { schema });
  // Queries and transactions use the same physical connection as the lock.
  // A dead backend cannot leave a worker free to write through another client.
  const db = new Proxy(base, {
    get(target, key) {
      const lease = leases.getStore();
      if (lease?.closed || lease?.failed) throw new MaintenanceBusy();
      const active = lease?.database ?? target;
      return Reflect.get(active, key, active);
    },
  });

  async function withCollection<T>(
    operation: () => Promise<T>,
    { signal, statementMs }: LeaseOptions = {},
  ): Promise<T> {
    if (leases.getStore()) {
      sessionGeneration();
      return operation();
    }
    const raw = await acquire(pool);
    const { connection: client, finish } = leasedClient(raw);
    const lease: Lease = {
      client,
      database: scopedDb(client),
      generation: 0,
      closed: false,
      failed: false,
    };
    const fail = () => {
      lease.failed = true;
    };
    raw.on("error", fail);
    try {
      await tryLock(client, true);
      const state = await readState(client);
      if (state.phase !== "idle" || signal?.aborted)
        throw new MaintenanceBusy();
      lease.generation = state.generation;
      if (statementMs) await limitStatements(client, statementMs);
      return await leases.run(lease, operation);
    } finally {
      // An HTTP disconnect must not release a restore mid-transaction.
      try {
        if (lease.restore) await lease.restore;
      } finally {
        lease.closed = true;
        const discard = lease.failed || !!signal?.aborted;
        try {
          const drained = finish();
          if (!discard) {
            await drained;
            await raw.query("SELECT pg_advisory_unlock_all()");
            if (statementMs) await raw.query("RESET statement_timeout");
          }
        } catch (error) {
          lease.failed = true;
          throw error;
        } finally {
          raw.off("error", fail);
          raw.release(discard || lease.failed);
        }
      }
    }
  }

  async function withRestore<T>(
    operation: (owner: string) => Promise<T>,
  ): Promise<T> {
    return withCollection(async () => {
      const lease = leases.getStore()!;
      if (lease.owner) return operation(lease.owner);
      if (lease.restore) throw new MaintenanceBusy();
      const client = lease.client;
      const run = async () => {
        await tryLock(client, false);
        const owner = randomUUID().replaceAll("-", "");
        const claimed = await client.query(
          "UPDATE collection_maintenance SET phase='draining',owner=$1,updated_at=now() WHERE id=$2 AND phase='idle' AND generation=$3",
          [owner, SINGLETON, lease.generation],
        );
        if (!claimed.rowCount) throw new MaintenanceBusy();
        try {
          await drain(client);
          const held = await client.query(
            "UPDATE collection_maintenance SET phase='restoring',updated_at=now() WHERE id=$1 AND owner=$2 AND phase='draining'",
            [SINGLETON, owner],
          );
          if (!held.rowCount) throw new MaintenanceBusy();
          lease.owner = owner;
          return await operation(owner);
        } finally {
          // A lost connection leaves the durable marker for startup recovery.
          lease.owner = undefined;
          if (!lease.failed) {
            await clear(client, owner);
            await reopen(client);
          }
        }
      };
      const pending = run();
      lease.restore = pending.then(
        () => undefined,
        () => undefined,
      );
      return pending;
    });
  }

  async function recoverCollection(reconcile: (state: State) => Promise<void>) {
    const client = await pool.connect();
    try {
      await tryLock(client, false);
      const state = await readState(client);
      if (state.phase === "idle") return;
      if (
        !state.owner ||
        !["draining", "restoring", "committed"].includes(state.phase)
      )
        throw new MaintenanceBusy();
      await drain(client);
      await reconcile(state);
      await clear(client, state.owner);
    } finally {
      client.release(true);
    }
  }
  return { db, withCollection, withRestore, recoverCollection };
}
