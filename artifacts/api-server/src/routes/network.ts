import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, networkPolicyTable } from "@workspace/db";
import { requirePermission } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { lockManager } from "../lib/admin-continuity";
import { confirmOperatorPassword } from "../lib/account-changes";
import { parseRanges, proxyTrust } from "../lib/network-address";
import { admits, clientAddress, networkPolicy, type NetworkRules } from "../lib/network-policy";

const router: IRouter = Router();
const refuse = (statusCode: number, code: string, message: string) => Object.assign(Error(message), { statusCode, code });

function parse(body: unknown): NetworkRules {
  const input = (body ?? {}) as Record<string, unknown>;
  const invalid = (message: string) => refuse(400, "VALIDATION_ERROR", message);
  const { mode, scope, allowed } = input;
  if (mode !== "any" && mode !== "private" && mode !== "listed") throw invalid("Choose who may connect.");
  if (scope !== "everyone" && scope !== "administrators") throw invalid("Choose whom the restriction covers.");
  if (typeof allowed !== "string" || allowed.length > 5_000) throw invalid("The address list is too long.");
  try {
    const ranges = parseRanges(allowed);
    if (mode === "listed" && !ranges.length) throw invalid("List at least one address or range.");
    return { mode, scope, allowed: ranges.join("\n") };
  } catch (err) {
    throw err instanceof RangeError ? invalid(err.message) : err;
  }
}

router.get("/system/network-policy", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const { mode, allowed, scope } = await networkPolicy();
    res.json({ mode, allowed, scope, yourAddress: clientAddress(req), proxyDependable: proxyTrust().dependable });
  } catch (err) {
    next(err);
  }
});

router.put("/system/network-policy", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const rules = parse(req.body);
    await confirmOperatorPassword(req);
    if (rules.mode !== "any" && !proxyTrust().dependable)
      throw refuse(409, "PROXY_NOT_LISTED", "Set MONDOIR_CM_TRUSTED_PROXIES to your proxy's address before restricting networks. A hop count lets any caller choose their address.");
    if (!admits(rules, clientAddress(req), req.operator!.user.role))
      throw refuse(409, "WOULD_LOCK_YOU_OUT", `This would shut out your own address (${clientAddress(req)}). Nothing was changed.`);
    await db.transaction(async (tx) => {
      await lockManager(tx, req.operator!);
      const before = await networkPolicy(tx);
      await tx.update(networkPolicyTable).set({ ...rules, updatedAt: new Date() }).where(eq(networkPolicyTable.id, 1));
      await recordAuditEvent({
        req,
        tx,
        procedure: "Access & Identity",
        action: "NETWORK_POLICY_CHANGED",
        entityType: "network_policy",
        entityId: 1,
        summary: `Changed network access to "${rules.mode}" for ${rules.scope}.`,
        details: { from: { mode: before.mode, scope: before.scope, allowed: before.allowed }, to: rules },
      });
    });
    res.json(rules);
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode && e.statusCode < 500) res.status(e.statusCode).json({ error: e.message, code: e.code });
    else next(err);
  }
});

export default router;
