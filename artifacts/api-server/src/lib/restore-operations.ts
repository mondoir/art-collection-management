// One outcome per restore request. "committed" is written by the transaction
// that replaces the data, so it is true exactly when the data was replaced. A
// request holds a session lock while it works: a "running" row whose lock is
// free belongs to a request that ended without replacing anything.
import type { Request } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, restoreOperationsTable as operations, sessionGeneration } from "@workspace/db";

const OPERATION_LOCK = 8842420;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST = 10;
export const NOTHING_CHANGED = "The restore did not finish and nothing was replaced.";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type RestoreOperation = typeof operations.$inferSelect;

const refuse = (statusCode: number, code: string, message: string) => Object.assign(new Error(message), { statusCode, code });
/** The sender names each restore it asks for, so that a repeated send is recognised. */
export function operationId(value: unknown) {
  if (value === undefined)
    throw refuse(400, "RESTORE_REFERENCE_REQUIRED", "Name this restore with a new UUID (operationId, or the X-Restore-Operation header) and send the same one if you repeat the request.");
  if (typeof value !== "string" || !UUID.test(value)) throw refuse(400, "VALIDATION_ERROR", "The restore reference is not valid.");
  return value.toLowerCase();
}

const fresh = (id: string, req: Request) => ({
  id,
  requestedBy: req.operator!.user.identity,
  requestedByName: req.operator!.user.fullName,
  generation: sessionGeneration(),
});
const lock = async (id: string) =>
  (await db.execute<{ held: boolean }>(sql`SELECT pg_try_advisory_lock(${OPERATION_LOCK}, hashtext(${id})) AS held`)).rows[0]!.held;
const unlock = (id: string) => db.execute(sql`SELECT pg_advisory_unlock(${OPERATION_LOCK}, hashtext(${id}))`);

/** Before anything is read or replaced. An identifier is used once. */
export async function claimRestore(id: string, req: Request) {
  const held = await lock(id);
  const [row] = held ? await db.insert(operations).values(fresh(id, req)).onConflictDoNothing().returning() : [];
  if (row) return;
  if (held) await unlock(id);
  throw refuse(409, "RESTORE_ALREADY_SUBMITTED", "This restore was already submitted. Check its outcome before starting another.");
}
export async function describeRestore(id: string, archiveSha256: string) {
  await db.update(operations).set({ archiveSha256, updatedAt: new Date() }).where(eq(operations.id, id));
}
/** Part of the replacing transaction. */
export async function commitRestore(tx: Tx, id: string, safetySnapshot: string | null, message: string) {
  const rows = await tx.update(operations).set({ state: "committed", safetySnapshot, message, updatedAt: new Date() })
    .where(and(eq(operations.id, id), eq(operations.state, "running"))).returning({ id: operations.id });
  if (rows.length !== 1) throw new Error("Lost the restore operation");
}
/** Records a failure. A committed restore is never changed by this. */
export async function failRestore(id: string, message: string, code: string | null = null) {
  await db.update(operations).set({ state: "unchanged", message, code, updatedAt: new Date() })
    .where(and(eq(operations.id, id), eq(operations.state, "running")));
}
export async function findRestore(id: string) {
  const [row] = await db.select().from(operations).where(eq(operations.id, id));
  return row ?? null;
}

/** A row nobody is working on any more has its final answer. */
async function conclude(row: RestoreOperation) {
  if (row.state !== "running" || !(await lock(row.id))) return row;
  try {
    await failRestore(row.id, NOTHING_CHANGED);
    return (await findRestore(row.id))!;
  } finally {
    await unlock(row.id);
  }
}
/** The answer for one request. Asking about one never received closes it, so it cannot arrive later. */
export async function settleRestore(id: string, req: Request) {
  await db.insert(operations).values({ ...fresh(id, req), state: "unchanged", message: "The server never received this restore. Nothing was replaced." }).onConflictDoNothing();
  return conclude((await findRestore(id))!);
}
export async function recentRestores() {
  const rows = await db.select().from(operations).orderBy(desc(operations.createdAt)).limit(LIST);
  const answered: RestoreOperation[] = [];
  for (const row of rows) answered.push(await conclude(row));
  return answered;
}
/** What the browser is told. */
export const shownRestore = ({ id, state, safetySnapshot, message, code, requestedByName, createdAt, updatedAt }: RestoreOperation) =>
  ({ id, state, safetySnapshot, message, code, requestedByName, createdAt, updatedAt });
