import { eq } from "drizzle-orm";
import { db, orgUsersTable as users, withCollection } from "@workspace/db";
import { recordAuditEvent } from "./audit";
import {
  ACTIVE,
  ADMIN,
  EMAIL_RE,
  lockAccounts,
  unlocked,
} from "./admin-continuity";
import { hashPassword, revokeAllUserSessions, verifyPassword } from "./auth";

const MAX_BYTES = 2048;
// Only the host CLI calls this entry point. Never read passwords from argv or environment.
export async function resetOffline() {
  if (process.stdin.isTTY) throw Error("A private input pipe is required.");
  let input = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    input += chunk;
    if (Buffer.byteLength(input) > MAX_BYTES) throw Error("Invalid input.");
  }
  const [email, password, end, ...rest] = input.split("\n");
  if (
    !email ||
    !EMAIL_RE.test(email) ||
    !password ||
    password.length < 12 ||
    password.length > 200 ||
    !password.trim() ||
    password.includes("\r") ||
    end !== "" ||
    rest.length
  )
    throw Error("Invalid input.");
  await withCollection(() =>
    db.transaction(async (tx) => {
      await lockAccounts(tx);
      const [owner] = await tx
        .select()
        .from(users)
        .where(eq(users.email, email.toLowerCase()))
        .for("update");
      if (!owner || owner.role !== ADMIN || owner.status !== ACTIVE)
        throw Error("Existing active administrator required.");
      if (!unlocked(owner)) throw new LockoutActive();
      if (await verifyPassword(password, owner.passwordHash))
        throw Error("New credential required.");
      await tx
        .update(users)
        .set({
          passwordHash: await hashPassword(password),
          mustChangePassword: true,
          securityRevision: owner.securityRevision + 1,
          lockedUntil: null,
          failedLoginAttempts: 0,
          updatedAt: new Date(),
        })
        .where(eq(users.id, owner.id));
      await revokeAllUserSessions(owner.id, tx);
      await recordAuditEvent({
        tx,
        actorName: "Host operator",
        procedure: "Access & Identity",
        action: "OFFLINE_ADMIN_RESET",
        entityType: "user",
        entityId: owner.id,
        summary:
          "Revoked sessions and required administrator password rotation.",
      });
    }),
  );
}
export class LockoutActive extends Error {}
