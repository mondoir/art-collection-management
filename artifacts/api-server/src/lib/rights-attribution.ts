import { asc, inArray } from "drizzle-orm";
import {
  rightsAttributionsTable as attributions,
  rightsHistoryTable as rights,
} from "@workspace/db";
import type { Tx } from "./publication-policy";
import { batches } from "./batch-insert";

/** One statement about who caused a rights event. */
export interface Claim {
  actorKind: string;
  actorId: number | null;
  actor: string | null;
  reason: string | null;
  actorEvidence: string | null;
}
type Kept = typeof attributions.$inferSelect;
type Added = Omit<typeof attributions.$inferInsert, "id">;

/** What the event itself says. Null when it does not say who caused it. */
export const ownClaim = (row: Partial<Claim>): Claim | null =>
  (row.actorKind ?? "unknown") === "unknown"
    ? null
    : {
        actorKind: row.actorKind!,
        actorId: row.actorId ?? null,
        actor: row.actor ?? null,
        reason: row.reason ?? null,
        actorEvidence: row.actorEvidence ?? null,
      };
const person = (c: Claim) => JSON.stringify([c.actorKind, c.actorId, c.actor]);
const silentOr = (a: string | null, b: string | null) => a === null || a === b;
/** Everything the new claim says is known already. */
const repeats = (known: Claim, claim: Claim) =>
  person(known) === person(claim) &&
  silentOr(claim.reason, known.reason) &&
  silentOr(claim.actorEvidence, known.actorEvidence);
const contradicts = (known: Claim, claim: Claim) =>
  person(known) !== person(claim) ||
  (known.reason !== null && !silentOr(claim.reason, known.reason));

const only = <T>(values: T[]) => {
  const [first, ...others] = new Set(values);
  return others.length ? null : (first ?? null);
};
/**
 * Who caused an event according to every record of it. When the records name
 * different actors the answer is that they are in dispute, never a choice.
 */
export function effectiveActor(row: Partial<Claim>, kept: Claim[]) {
  const own = ownClaim(row);
  const claims = own ? [own, ...kept] : kept;
  const reason = only(claims.flatMap((c) => c.reason ?? []));
  const [first] = claims;
  if (!first) return { actorKind: "unknown", actor: null, reason, claims };
  if (claims.some((c) => person(c) !== person(first)))
    return { actorKind: "disputed", actor: null, reason, claims };
  return { actorKind: first.actorKind, actor: first.actor, reason, claims };
}

/** What archives added about these events, by event key. */
export async function claimsFor(tx: Tx, keys: string[]) {
  const found = new Map<string, Kept[]>();
  if (!keys.length) return found;
  for (const row of await tx
    .select()
    .from(attributions)
    .where(inArray(attributions.eventKey, keys))
    .orderBy(asc(attributions.id)))
    found.set(row.eventKey, [...(found.get(row.eventKey) ?? []), row]);
  return found;
}

/**
 * Keep what an archive says about events that are stored here. The key is the
 * one under which this installation holds the event. The events themselves do
 * not change. Returns how many claims contradict what was known.
 */
export async function keepClaims(
  tx: Tx,
  incoming: { key: string; claims: (Claim & Partial<Added>)[] }[],
  from: string | null,
) {
  const keys = incoming.filter((e) => e.claims.length).map((e) => e.key);
  if (!keys.length) return 0;
  const known = new Map<string, Claim[]>(await claimsFor(tx, keys));
  for (const row of await tx
    .select()
    .from(rights)
    .where(inArray(rights.eventKey, keys))) {
    const own = ownClaim(row);
    if (own) known.set(row.eventKey, [own, ...(known.get(row.eventKey) ?? [])]);
  }
  let contradictions = 0;
  const added: Added[] = [];
  for (const { key, claims } of incoming)
    for (const claim of claims) {
      const before = known.get(key) ?? [];
      if (before.some((c) => repeats(c, claim))) continue;
      if (before.some((c) => contradicts(c, claim))) contradictions++;
      known.set(key, [...before, claim]);
      added.push({
        ...claim,
        eventKey: key,
        sourceInstallation: claim.sourceInstallation ?? from,
      });
    }
  for (const batch of batches(9, added))
    await tx.insert(attributions).values(batch);
  return contradictions;
}
