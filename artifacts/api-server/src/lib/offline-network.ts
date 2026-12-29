import { eq } from "drizzle-orm";
import { db, networkPolicyTable, withCollection } from "@workspace/db";
import { recordAuditEvent } from "./audit";
import { lockAccounts } from "./admin-continuity";
import { networkPolicy } from "./network-policy";

/** Host-only recovery from a network restriction that shuts everyone out. It grants no sign-in by itself. */
export async function resetNetworkOffline() {
  await withCollection(() =>
    db.transaction(async (tx) => {
      await lockAccounts(tx);
      await networkPolicy(tx);
      await tx.update(networkPolicyTable).set({ mode: "any", updatedAt: new Date() }).where(eq(networkPolicyTable.id, 1));
      await recordAuditEvent({
        tx,
        actorName: "Host operator",
        procedure: "Access & Identity",
        action: "OFFLINE_NETWORK_RESET",
        entityType: "network_policy",
        entityId: 1,
        summary: "Removed the network restriction from the host.",
      });
    }),
  );
}
