import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db, networkPolicyTable } from "@workspace/db";
import { inRanges, parseRanges, PRIVATE_RANGES, proxyTrust } from "./network-address";

export type NetworkPolicy = typeof networkPolicyTable.$inferSelect;
export type NetworkRules = Pick<NetworkPolicy, "mode" | "allowed" | "scope">;
type Reader = Pick<typeof db, "select" | "insert">;

export class NetworkDenied extends Error {
  readonly statusCode = 403;
  readonly code = "NETWORK_DENIED";
  constructor() {
    super("Sign-in is not allowed from this network.");
  }
}

export async function networkPolicy(reader: Reader = db): Promise<NetworkPolicy> {
  const read = () => reader.select().from(networkPolicyTable).where(eq(networkPolicyTable.id, 1));
  let [row] = await read();
  if (!row) {
    await reader.insert(networkPolicyTable).values({ id: 1 }).onConflictDoNothing();
    [row] = await read();
  }
  return row!;
}

export const clientAddress = (req: Request) => req.ip || req.socket.remoteAddress || "";

export function admits(rules: NetworkRules, address: string, role: string, dependable = proxyTrust().dependable): boolean {
  if (rules.mode === "any" || (rules.scope === "administrators" && role !== "super_admin")) return true;
  // Behind an unlisted proxy the address proves nothing, so a restriction refuses.
  if (!dependable) return false;
  return inRanges(address, rules.mode === "private" ? PRIVATE_RANGES : parseRanges(rules.allowed));
}

export async function requireNetwork(req: Request, role: string, reader: Reader = db) {
  if (!admits(await networkPolicy(reader), clientAddress(req), role)) throw new NetworkDenied();
}

/** Applies to sessions already open. Leaving is always allowed; public routes have no operator. */
export async function enforceNetwork(req: Request, res: Response, next: NextFunction) {
  try {
    if (req.operator && req.path !== "/auth/logout") await requireNetwork(req, req.operator.user.role);
    next();
  } catch (err) {
    if (err instanceof NetworkDenied) res.status(err.statusCode).json({ error: err.message, code: err.code });
    else next(err);
  }
}
