import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { db, sessionGeneration, sessionPolicyTable, userSessionsTable } from "@workspace/db";
import { isLive, type SessionLimits } from "./session-clock";

export type SessionPolicy = typeof sessionPolicyTable.$inferSelect;
type Reader = Pick<typeof db, "select" | "insert">;

/** The installation's policy, created with its defaults when first needed. */
export async function sessionPolicy(reader: Reader = db): Promise<SessionPolicy> {
  const read = () => reader.select().from(sessionPolicyTable).where(eq(sessionPolicyTable.id, 1));
  let [row] = await read();
  if (!row) {
    // A schema created without migrations has the table but not the row.
    await reader.insert(sessionPolicyTable).values({ id: 1 }).onConflictDoNothing();
    [row] = await read();
  }
  return row!;
}

/** Super Admins take the tighter of the general and the privileged limits. */
export function limitsFor(policy: SessionPolicy, role: string): SessionLimits {
  const admin = role === "super_admin";
  const tighter = (general: number, privileged: number | null) =>
    admin && privileged !== null ? Math.min(general, privileged) : general;
  const max = admin && policy.adminMaxSessions !== null
    ? Math.min(policy.maxSessions ?? Infinity, policy.adminMaxSessions)
    : policy.maxSessions;
  return {
    maxSessions: max,
    idleMinutes: tighter(policy.idleMinutes, policy.adminIdleMinutes),
    absoluteHours: tighter(policy.absoluteHours, policy.adminAbsoluteHours),
  };
}

/** The account's sessions which still grant access, oldest first. */
export async function liveSessions(userId: number, role: string, reader: Reader = db, now = new Date()) {
  const limits = limitsFor(await sessionPolicy(reader), role);
  const rows = await reader
    .select()
    .from(userSessionsTable)
    .where(and(
      eq(userSessionsTable.userId, userId),
      eq(userSessionsTable.generation, sessionGeneration()),
      isNull(userSessionsTable.revokedAt),
      gt(userSessionsTable.expiresAt, now),
    ))
    .orderBy(asc(userSessionsTable.createdAt), asc(userSessionsTable.id));
  return rows.filter((row) => isLive(row, limits, now));
}
