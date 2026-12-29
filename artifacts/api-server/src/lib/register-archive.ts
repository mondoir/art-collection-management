import { readDecision } from "./disposal";
import { insertRows } from "./batch-insert";
import { z } from "@workspace/api-zod";
import { db, permanentRegisterTable as ledger } from "@workspace/db";
import { asc } from "drizzle-orm";
import type { BackupArchivePayload } from "./backup-codec";

const text = z.string().refine((v) => !v.includes("\0"));
const entry = z
  .object({
    registerId: z.uuid(),
    custodyRecord: text.nullable().default(null),
    revision: z.int().positive(),
    objectNumber: text,
    accessionNumber: text.nullable(),
    previousNumber: text.nullable(),
    otherNumbers: text.nullable(),
    title: text,
    artistMaker: text,
    legalStatus: text,
    deaccessioned: z.boolean(),
    annotation: text.nullable(),
    event: z.enum([
      "baseline",
      "registered",
      "renumbered",
      "deaccessioned",
      "annotated",
      "recovered",
    ]),
    createdAt: z.iso.datetime(),
  })
  .strict();
const schema = z
  .object({
    version: z.literal(1),
    count: z.int().nonnegative(),
    entries: z.array(entry),
  })
  .strict();
export type RegisterArchive = z.infer<typeof schema>;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const project = ({
  id: _,
  createdAt,
  ...record
}: typeof ledger.$inferSelect) => ({
  ...record,
  createdAt: createdAt.toISOString(),
});
export async function captureRegister(tx: Tx): Promise<RegisterArchive> {
  const rows = await tx.select().from(ledger).orderBy(asc(ledger.id));
  return schema.parse({
    version: 1,
    count: rows.length,
    entries: rows.map(project),
  });
}
export function checkRegister(
  archive: BackupArchivePayload,
  artworks: Record<string, unknown>[],
) {
  const hasIdentity = artworks.some((r) => r.registerId !== undefined);
  if (archive.register === undefined && !hasIdentity) {
    if (artworks.some((work) => work.custodyRecord != null))
      throw Error("A disposal requires register history.");
    return;
  }
  const result = schema.safeParse(archive.register);
  if (!result.success || result.data.entries.length !== result.data.count)
    throw Error("Invalid permanent register manifest.");
  const revisions = new Set<string>();
  const last = new Map<string, RegisterArchive["entries"][number]>();
  for (const row of result.data.entries) {
    const previous = last.get(row.registerId);
    if (row.custodyRecord) {
      const record = readDecision(row.custodyRecord);
      revisions.add(`${row.registerId}:${row.custodyRecord}`);
      if (
        (record.handover && !previous?.custodyRecord) ||
        !row.deaccessioned ||
        (record.handover && record.handover.registerId !== row.registerId)
      )
        throw Error("Invalid disposal revision.");
    }
    if (
      previous?.custodyRecord &&
      previous.custodyRecord !== row.custodyRecord
    ) {
      const prior = readDecision(previous.custodyRecord);
      if (prior.handover || !row.custodyRecord)
        throw Error("Cannot remove physical custody evidence.");
      const { handover, ...decision } = readDecision(row.custodyRecord);
      if (!handover || JSON.stringify(prior) !== JSON.stringify(decision))
        throw Error("Cannot change approval history.");
    }
    if (
      row.revision !== (previous?.revision ?? 0) + 1 ||
      (previous?.deaccessioned && !row.deaccessioned) ||
      (previous?.accessionNumber && !row.accessionNumber)
    )
      throw Error("Inconsistent permanent register revisions.");
    last.set(row.registerId, row);
  }
  const identities = new Set<string>();
  for (const artwork of artworks) {
    if (artwork.custodyRecord != null) {
      const record = readDecision(String(artwork.custodyRecord));
      if (
        !revisions.has(`${artwork.registerId}:${artwork.custodyRecord}`) ||
        artwork.status !== "deaccessioned" ||
        artwork.legalStatus !== "deaccessioned" ||
        (record.handover &&
          (record.handover.registerId !== artwork.registerId ||
            artwork.currentLocationId != null))
      )
        throw Error("Invalid disposal custody.");
    }
    if (artwork.registerId === undefined) {
      if (hasIdentity) throw Error("Missing register identity.");
      continue;
    }
    const parsed = z.uuid().safeParse(artwork.registerId);
    if (!parsed.success) throw Error("Invalid register identity.");
    if (identities.has(parsed.data))
      throw Error("Duplicate permanent register identity.");
    identities.add(parsed.data);
    if (artwork.deletedAt && last.has(parsed.data))
      throw Error("Cannot archive a registered work.");
  }
}
// Append only. A matching revision must describe exactly the same event, not
// simply have the same ordinal. Local serial IDs have no portable meaning.
export async function mergeRegister(tx: Tx, archive: BackupArchivePayload) {
  if (!archive.register?.count) return;
  const local = await captureRegister(tx);
  const key = (r: RegisterArchive["entries"][number]) =>
    `${r.registerId}:${r.revision}`;
  const existing = new Map(
    local.entries.map((r) => [key(r), JSON.stringify(r)]),
  );
  const missing: Record<string, unknown>[] = [];
  for (const item of archive.register.entries) {
    const known = existing.get(key(item));
    if (known !== undefined) {
      if (known !== JSON.stringify(entry.parse(item)))
        throw Object.assign(
          new Error(
            "A permanent register revision conflicts with this installation. Reconcile the two histories before restoring.",
          ),
          { code: "REGISTER_CONFLICT", statusCode: 409 },
        );
      continue;
    }
    missing.push({ ...item, createdAt: new Date(item.createdAt) });
  }
  // Row triggers still validate each revision in archive order.
  await insertRows(tx, ledger, missing);
}

// Before stable identities, neither a catalogue ID nor a number alone identifies a work.
// Link only when a single recorded revision agrees on both numbers, title and maker.
export async function linkLegacy(tx: Tx, rows: Record<string, unknown>[]) {
  if (!rows.some((row) => row.registerId === undefined)) return;
  const identities = new Map<string, string>();
  const key = (r: Record<string, unknown>) =>
    JSON.stringify([
      r.objectNumber,
      r.accessionNumber ?? null,
      r.title,
      r.artistMaker,
    ]);
  for (const item of (await captureRegister(tx)).entries) {
    const previous = identities.get(key(item));
    identities.set(
      key(item),
      previous !== undefined && previous !== item.registerId
        ? ""
        : item.registerId,
    );
  }
  for (const row of rows) {
    if (row.registerId !== undefined) continue;
    const match = identities.get(key(row));
    if (match) row.registerId = match;
  }
}
