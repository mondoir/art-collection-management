import { receiptHistoryTable as history, entryExitsTable } from "@workspace/db";
import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import { insertNew } from "./batch-insert";
import { z } from "@workspace/api-zod";
import { handover, type Tx } from "./receipt-policy";
import type { BackupArchivePayload } from "./backup-codec";

const manifest = z
  .object({
    version: z.literal(1),
    count: z.int().nonnegative(),
    entries: z.array(
      z.object({ receiptKey: z.uuid(), document: z.string() }).strict(),
    ),
  })
  .strict();
export type ReceiptArchive = z.infer<typeof manifest>;
export async function captureReceipts(tx: Tx): Promise<ReceiptArchive> {
  const entries = await tx
    .select()
    .from(history)
    .orderBy(asc(history.receiptKey));
  return { version: 1, count: entries.length, entries };
}
const cols = getTableColumns(entryExitsTable);
const documentSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);
// The party identification sits beside the sealed content, as in receipt_document().
const excluded = new Set(["createdAt", "updatedAt", "counterpartyId", "counterpartyBasis"]);
const fields = Object.entries(cols).filter(([k]) => !excluded.has(k));
export function checkReceipts(
  archive: BackupArchivePayload,
  d: BackupArchivePayload["data"],
) {
  if (archive.receipts === undefined) {
    if (
      d.entryExits?.some(
        (r) => r.receiptKey || r.procedureEvidence || r.sourceLoanId,
      ) ||
      d.artworks.some((w) => w.ownerReturn)
    )
      throw Error("Missing custody evidence manifest.");
    return;
  }
  const parsed = manifest.safeParse(archive.receipts);
  if (!parsed.success || parsed.data.count !== parsed.data.entries.length)
    throw Error("Invalid receipt history.");
  const documents = new Map<string, Record<string, unknown>>();
  for (const row of parsed.data.entries) {
    const doc = documentSchema.parse(JSON.parse(row.document));
    if (
      doc.receipt_key !== row.receiptKey ||
      documents.has(row.receiptKey) ||
      Object.keys(doc).length !== fields.length ||
      !fields.every(([, c]) => Object.hasOwn(doc, c.name)) ||
      ["received", "dispatched", "open"].includes(String(doc.status))
    )
      throw Error("Invalid sealed document.");
    documents.set(row.receiptKey, doc);
  }
  const exits = new Map<string, Record<string, unknown>>();
  const keys = new Map<string, Record<string, unknown>>();
  const loans = new Set(d.loans.map((l) => l.id));
  for (const receipt of d.entryExits ?? []) {
    const key = z.uuid().parse(receipt.receiptKey);
    if (
      keys.has(key) ||
      (receipt.sourceLoanId != null && !loans.has(receipt.sourceLoanId))
    )
      throw Error("Invalid receipt identity or loan.");
    keys.set(key, receipt);
    const doc = documents.get(key);
    if (
      !doc &&
      !["received", "dispatched", "open"].includes(String(receipt.status))
    )
      throw Error("Missing sealed receipt.");
    if (doc && fields.some(([k, c]) => (receipt[k] ?? null) !== doc[c.name]))
      throw Error("Sealed receipt content changed.");
    if (receipt.procedureEvidence != null) {
      const events = z
        .array(z.object({ registerId: z.uuid(), date: z.iso.date() }))
        .nonempty()
        .parse(JSON.parse(String(receipt.procedureEvidence)));
      if (receipt.reason === "return_to_owner") {
        const registerId = events[0]!.registerId;
        if (exits.has(registerId)) throw Error("Duplicate owner release.");
        exits.set(registerId, receipt);
      }
      if (events.some((e) => e.date < String(receipt.recordedDate)))
        throw Error("Procedure predates receipt.");
    }
  }
  for (const work of d.artworks) {
    if (work.ownerReturn == null) {
      if (work.status === "returned_to_owner")
        throw Error("Missing owner return.");
      continue;
    }
    const event = handover.parse(JSON.parse(String(work.ownerReturn)));
    const r = keys.get(event.receiptKey);
    const exit = exits.get(event.registerId);
    if (
      !exit ||
      exit.artworkId !== work.id ||
      exit.notes !== event.reference ||
      exit.counterpartyName !== event.recipient ||
      exit.recordedDate !== event.date ||
      exit.status !== "returned" ||
      exit.referenceNumber !== `X-${event.receiptKey}-${work.id}`
    )
      throw Error("Owner return does not match the sealed exit.");
    exits.delete(event.registerId);
    if (
      !r ||
      r.recordType !== "entry" ||
      event.date < String(r.recordedDate) ||
      event.registerId !== work.registerId ||
      work.currentLocationId != null ||
      work.status !== "returned_to_owner" ||
      work.legalStatus !== "temporary_deposit" ||
      !(
        r.artworkId === work.id ||
        d.entryExitObjects?.some(
          (l) => l.artworkId === work.id && l.entryExitId === r.id,
        )
      )
    )
      throw Error("Invalid owner-return linkage.");
  }
  if (exits.size) throw Error("Orphaned owner release.");
}
export async function mergeReceipts(tx: Tx, archive: BackupArchivePayload) {
  const entries = archive.receipts?.entries ?? [];
  const added = await insertNew(
    tx,
    history,
    entries,
    sql<string>`${history.receiptKey}`,
  );
  for (const row of entries) {
    if (added.has(row.receiptKey)) continue;
    const [same] = await tx
      .select({
        matches: sql<boolean>`${history.document}::jsonb=${row.document}::jsonb`,
      })
      .from(history)
      .where(eq(history.receiptKey, row.receiptKey));
    if (!same?.matches) throw Error("Conflicting sealed receipt.");
  }
}
