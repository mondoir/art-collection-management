import { createHash } from "node:crypto";
import { getTableColumns, inArray, asc, eq } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import {
  auditLogsTable as audit,
  maintenanceTable as control,
  rightsAttributionsTable as attributions,
  rightsHistoryTable as rights,
} from "@workspace/db";
import type { Tx } from "./publication-policy";
import type { BackupArchivePayload } from "./backup-codec";
import { batches } from "./batch-insert";
import { keepClaims, ownClaim, type Claim } from "./rights-attribution";

type Row = Record<string, unknown>;
type History = typeof audit | typeof rights;
const uuid = z.uuid();
const text = z.string().refine((v) => !v.includes("\0"));
const entry = z
  .object({
    id: z.int().positive(),
    eventKey: uuid,
    sourceInstallation: uuid.nullable(),
    sourceId: z.int().positive().nullable(),
    identityConflict: z.boolean(),
    registerId: uuid,
    artworkId: z.int().positive(),
    objectNumber: text,
    title: text,
    decision: z.enum([
      "recorded",
      "approved",
      "revoked",
      "invalidated",
      "withdrawn",
    ]),
    channel: text,
    purpose: text,
    reviewerId: z.int(),
    reviewer: text,
    holder: text,
    evidence: text,
    begins: z.iso.date(),
    expires: z.iso.date(),
    mediaId: z.int().nullable(),
    mediaChecksum: text.nullable(),
    reviewedAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
  })
  .strict();
const attributed = entry
  .extend({
    actorKind: z.enum(["user", "system", "unknown"]),
    actorId: z.int().nullable(),
    actor: text.nullable(),
    reason: text.nullable(),
    actorEvidence: uuid.nullable(),
  })
  .refine((e) =>
    e.actorKind === "user"
      ? e.actorId !== null && e.actor !== null
      : e.actorId === null && e.actor === null,
  );
const attribution = z
  .object({
    eventKey: uuid,
    actorKind: z.enum(["user", "system"]),
    actorId: z.int().nullable(),
    actor: text.nullable(),
    reason: text.nullable(),
    actorEvidence: uuid.nullable(),
    sourceInstallation: uuid.nullable(),
    createdAt: z.iso.datetime(),
  })
  .strict()
  .refine((a) =>
    a.actorKind === "user"
      ? a.actorId !== null && a.actor !== null
      : a.actorId === null && a.actor === null,
  );
const manifestOf = <V extends 1 | 2, E extends z.ZodType>(version: V, of: E) =>
  z
    .object({
      version: z.literal(version),
      count: z.int().nonnegative(),
      entries: z.array(of),
    })
    .strict();
const manifest = z.discriminatedUnion("version", [
  // Names only the reviewer. Who caused those events stays unknown.
  manifestOf(1, entry),
  manifestOf(2, attributed),
  // Also carries what other archives said about who caused these events.
  z
    .object({
      version: z.literal(3),
      count: z.int().nonnegative(),
      entries: z.array(attributed),
      attributions: z.array(attribution).min(1),
    })
    .strict(),
]);
export type RightsArchive = z.infer<typeof manifest>;
export async function captureRights(tx: Tx): Promise<RightsArchive> {
  const entries = await tx.select().from(rights).orderBy(asc(rights.id));
  const said = await tx
    .select()
    .from(attributions)
    .orderBy(asc(attributions.id));
  return manifest.parse({
    version: said.length ? 3 : 2,
    count: entries.length,
    entries: entries.map((row) => ({
      ...row,
      reviewedAt: row.reviewedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    })),
    ...(said.length && {
      attributions: said.map(({ id: _, ...row }) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    }),
  });
}
export function checkRights({ rights: archived }: BackupArchivePayload) {
  // Archives written before rights history existed carry none.
  if (archived === undefined) return;
  const parsed = manifest.safeParse(archived);
  const keys = new Set(parsed.data?.entries.map((e) => e.eventKey));
  if (!parsed.success || parsed.data.entries.length !== parsed.data.count)
    throw Error("Invalid rights history.");
  if (keys.size !== parsed.data.count)
    throw Error("Duplicate rights history identity.");
  if (
    parsed.data.version === 3 &&
    parsed.data.attributions.some((a) => !keys.has(a.eventKey))
  )
    throw Error("Invalid rights history: attribution of an unknown event.");
}

/** Must equal legacy_event_key in migration 0026. */
function derivedKey(origin: string, kind: string, id: unknown) {
  const hex = createHash("md5").update(`${origin}:${kind}:${id}`).digest("hex");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
const identity = new Set([
  "id",
  "eventKey",
  "sourceInstallation",
  "sourceId",
  "identityConflict",
]);
const attributionColumns = [
  "actorKind",
  "actorId",
  "actor",
  "reason",
  "actorEvidence",
];
/**
 * What the event says, without where it is stored. Who caused it is compared
 * apart: a statement about the actor never makes one event into two.
 */
function meaning(table: History, row: Row) {
  const said = Object.keys(getTableColumns(table))
    .filter(
      (key) =>
        !identity.has(key) &&
        !(table === rights && attributionColumns.includes(key)),
    )
    .map((key) => row[key] ?? null);
  return createHash("sha256").update(JSON.stringify(said)).digest("hex");
}
/**
 * Add the archived events that this installation does not hold yet. Events are
 * compared by portable identity and by content. When two different events claim
 * one identity both are kept and the added one is marked, never dropped. What
 * the archive says about the actor of an event held here is kept beside it.
 */
export async function mergeHistory(
  tx: Tx,
  table: History,
  kind: "audit" | "rights",
  rows: Row[],
  origin: string,
  archived: z.infer<typeof attribution>[] = [],
) {
  const claimed = new Map<string, z.infer<typeof attribution>[]>();
  for (const claim of archived)
    claimed.set(claim.eventKey, [
      ...(claimed.get(claim.eventKey) ?? []),
      claim,
    ]);
  const [here] = await tx
    .select({ id: control.installationId })
    .from(control)
    .where(eq(control.id, 1));
  const from = uuid.safeParse(origin).data ?? null;
  const columns = Object.keys(getTableColumns(table)).length;
  let conflicts = 0;
  for (const batch of batches(columns, rows)) {
    const incoming = batch.map((row) => {
      const { id, ...said } = row;
      const dated: Row = { ...said };
      for (const key of ["createdAt", "reviewedAt"])
        if (typeof said[key] === "string") dated[key] = new Date(said[key]);
      const known = typeof row.eventKey === "string";
      const key = known ? String(row.eventKey) : derivedKey(origin, kind, id);
      const content = meaning(table, dated);
      return {
        content,
        key,
        // Before recovery identities, an archive could not name its origin.
        local: known || !here ? key : derivedKey(here.id, kind, id),
        conflict: derivedKey(key, "conflict", content),
        values: {
          ...dated,
          sourceInstallation: known ? (row.sourceInstallation ?? null) : from,
          sourceId: row.sourceId ?? id,
          identityConflict: row.identityConflict ?? false,
        } as Row,
        claims:
          table === rights
            ? [
                ...[ownClaim(row as Partial<Claim>) ?? []].flat(),
                ...(claimed.get(key) ?? []).map((claim) => ({
                  ...claim,
                  createdAt: new Date(claim.createdAt),
                })),
              ]
            : [],
      };
    });
    const candidates = incoming.flatMap((e) => [e.key, e.local, e.conflict]);
    const present = new Map<string, string>();
    const unique = [...new Set(candidates)];
    const found: (typeof audit.$inferSelect | typeof rights.$inferSelect)[] =
      table === audit
        ? await tx.select().from(audit).where(inArray(audit.eventKey, unique))
        : await tx
            .select()
            .from(rights)
            .where(inArray(rights.eventKey, unique));
    for (const row of found) present.set(row.eventKey, meaning(table, row));
    const added: Row[] = [];
    const stored: {
      key: string;
      claims: (typeof incoming)[number]["claims"];
    }[] = [];
    for (const { key, local, conflict, content, values, claims } of incoming) {
      let held = [key, local].find((k) => present.get(k) === content);
      if (!held) {
        held = present.has(key) ? conflict : key;
        if (!present.has(held)) {
          if (held === conflict) conflicts++;
          present.set(held, content);
          added.push({
            ...values,
            eventKey: held,
            ...(held === conflict && { identityConflict: true }),
          });
        }
      }
      stored.push({ key: held, claims });
    }
    if (added.length) await tx.insert(table).values(added as never[]);
    conflicts += await keepClaims(tx, stored, from);
  }
  return conflicts;
}
