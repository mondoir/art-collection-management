// What became of each confirmed import. A reply can be lost at any point, so the
// server keeps the answer: an import is claimed before its work starts, and
// stopping one that has not committed makes sure it never will. A reference
// belongs to one person and one collection; after a restore it answers only
// that the collection was replaced.
import { createHash } from "node:crypto";
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { db, sessionGeneration, importOperationsTable as operations, migrationBatchesTable as batches } from "@workspace/db";

/** Imports, rollbacks and questions about them take turns under this lock. */
export const IMPORT_LOCK = 8842201;
/** How long an answer is kept. A batch keeps its reference for good. */
export const IMPORT_RECEIPT_DAYS = 90;
type Executor = Pick<typeof db, "select" | "insert" | "update" | "delete">;
export type Operation = typeof operations.$inferSelect;
export type Actor = { id: number; identity: string };
export class ImportRefused extends Error {
  constructor(message: string, readonly code: string, readonly statusCode = 409) {
    super(message);
  }
}
const sorted = (value: unknown): unknown =>
  value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)])) : value;
/** Everything that decides what an import does, in one value. */
export const intentOf = (intent: Record<string, unknown>) => createHash("sha256").update(JSON.stringify(sorted(intent))).digest("hex");

const superseded = (row: Operation) => row.invalidatedAt !== null || row.collectionGeneration !== sessionGeneration();
const owned = (id: string, actor: Actor) => and(eq(operations.id, id), eq(operations.actorIdentity, actor.identity));
const fresh = (id: string, actor: Actor) => ({ id, userId: actor.id, actorIdentity: actor.identity, collectionGeneration: sessionGeneration() });

async function find(executor: Executor, id: string) {
  const [row] = await executor.select().from(operations).where(eq(operations.id, id)).for("update");
  return row;
}
/** The batch an import wrote, found by the reference and never by its number. */
export async function batchOf(executor: Executor, id: string) {
  const [batch] = await executor.select().from(batches).where(eq(batches.operationId, id));
  return batch;
}

/** Refuses a reference that belongs to something else or is already closed. */
export async function claimed(executor: Executor, id: string, actor: Actor, fingerprint: string): Promise<Operation> {
  const row = await find(executor, id);
  if (!row || row.actorIdentity !== actor.identity)
    throw new ImportRefused("This import reference was already used for something else.", "OPERATION_REUSED");
  if (superseded(row))
    throw new ImportRefused("The collection was restored from a backup after this import was sent. Check the batch history before importing again.", "OPERATION_SUPERSEDED");
  if (row.fingerprint && row.fingerprint !== fingerprint)
    throw new ImportRefused("This import reference was already used for something else.", "OPERATION_REUSED");
  if (row.state === "failed" || row.state === "cancelled")
    throw new ImportRefused("This import was stopped and nothing was imported. Start it again.", "OPERATION_CLOSED");
  return row;
}

/** Recorded before any work, in its own transaction. */
export async function claim(id: string, actor: Actor, filename: string, fingerprint: string): Promise<Operation> {
  return db.transaction(async (tx) => {
    await tx.delete(operations).where(lt(operations.createdAt, sql`now() - make_interval(days => ${IMPORT_RECEIPT_DAYS})`));
    if (!(await find(tx, id)) && (await batchOf(tx, id)))
      throw new ImportRefused("This import was stopped and nothing was imported. Start it again.", "OPERATION_CLOSED");
    await tx.insert(operations).values({ ...fresh(id, actor), filename, fingerprint, state: "running" }).onConflictDoNothing();
    return claimed(tx, id, actor, fingerprint);
  });
}
export const committed = (executor: Executor, id: string, batchId: number) =>
  executor.update(operations).set({ state: "committed", batchId }).where(eq(operations.id, id));
/** The work was rolled back. A request that has since succeeded is left alone. */
export const failed = (id: string, actor: Actor, error: string) =>
  db.update(operations).set({ state: "failed", error }).where(and(owned(id, actor), eq(operations.state, "running")));

async function outcome(executor: Executor, id: string, actor: Actor) {
  const [row] = await executor.select().from(operations).where(owned(id, actor));
  if (!row) return { state: "unknown" as const, batch: null, error: null };
  const batch = await batchOf(executor, id);
  const replaced = superseded(row);
  return {
    state: replaced ? "invalidated" : row.state,
    error: replaced ? null : row.error,
    batch: batch ? { batchCode: batch.batchCode, createdCount: batch.createdCount, skippedCount: batch.skippedCount, entityType: batch.entityType, status: batch.status } : null,
  };
}

/** Waits for an import that is being written, then reports. */
export const report = (id: string, actor: Actor) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${IMPORT_LOCK})`);
    return outcome(tx, id, actor);
  });

/**
 * A definite answer: whatever has not committed by now never will, also when the
 * request is still on its way.
 */
export const settle = (id: string, actor: Actor) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${IMPORT_LOCK})`);
    // A batch that already carries the reference cannot be declared stopped.
    if (!(await batchOf(tx, id)))
      await tx.insert(operations).values({ ...fresh(id, actor), filename: "", fingerprint: "", state: "cancelled" }).onConflictDoNothing();
    await tx.update(operations).set({ state: "cancelled" })
      .where(and(owned(id, actor), eq(operations.state, "running"), isNull(operations.invalidatedAt), eq(operations.collectionGeneration, sessionGeneration())));
    return outcome(tx, id, actor);
  });

/** This person's imports that have no answer yet. */
export const unsettled = (actor: Actor) =>
  db.select({ id: operations.id, filename: operations.filename, createdAt: operations.createdAt }).from(operations)
    .where(and(eq(operations.actorIdentity, actor.identity), eq(operations.state, "running"), isNull(operations.invalidatedAt), eq(operations.collectionGeneration, sessionGeneration())))
    .orderBy(desc(operations.createdAt))
    .limit(20);
