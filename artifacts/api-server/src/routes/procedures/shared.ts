import { eq, inArray, sql } from "drizzle-orm";
import { db, artworksTable, entryExitsTable, loansTable, loanObjectsTable, collectionUsesTable } from "@workspace/db";

export function parseArtworkIdList(primaryId: number | null | undefined, rawIds: unknown): number[] {
  const out = new Set<number>();
  if (typeof primaryId === "number" && Number.isInteger(primaryId) && primaryId > 0) {
    out.add(primaryId);
  }
  if (Array.isArray(rawIds)) {
    for (const v of rawIds) {
      const n = Number(v);
      if (Number.isInteger(n) && n > 0) out.add(n);
    }
  }
  return Array.from(out);
}

/** H2 + J4 + P0-A: Check loan date overlap across primary loans, relational loan_objects, AND active collection_uses inside a transaction. */
export async function findConflictingLoan(
  artworkIds: number[],
  startDate: string,
  endDate: string,
  excludeLoanId?: number,
  executor: Pick<typeof db, "select"> = db,
) {
  if (artworkIds.length === 0) return undefined;
  const directLoans = await executor
    .select({
      id: loansTable.id,
      loanNumber: loansTable.loanNumber,
      startDate: loansTable.startDate,
      endDate: loansTable.endDate,
      status: loansTable.status,
    })
    .from(loansTable)
    .where(inArray(loansTable.artworkId, artworkIds));
  const joinedLoanRows = await executor
    .select({ loanId: loanObjectsTable.loanId })
    .from(loanObjectsTable)
    .where(inArray(loanObjectsTable.artworkId, artworkIds));
  const activeUses = await executor
    .select({
      id: collectionUsesTable.id,
      useNumber: collectionUsesTable.useNumber,
      startDate: collectionUsesTable.startDate,
      endDate: collectionUsesTable.endDate,
      status: collectionUsesTable.status,
    })
    .from(collectionUsesTable)
    .where(inArray(collectionUsesTable.artworkId, artworkIds));

  const seenIds = new Set(directLoans.map((l) => l.id));
  const extraLoanIds = Array.from(new Set(joinedLoanRows.map((r) => r.loanId))).filter((id) => !seenIds.has(id));
  const extraLoans =
    extraLoanIds.length > 0
      ? await executor
          .select({
            id: loansTable.id,
            loanNumber: loansTable.loanNumber,
            startDate: loansTable.startDate,
            endDate: loansTable.endDate,
            status: loansTable.status,
          })
          .from(loansTable)
          .where(inArray(loansTable.id, extraLoanIds))
      : [];

  const loanHit = [...directLoans, ...extraLoans].find(
    (l) =>
      l.id !== excludeLoanId &&
      l.status !== "returned" &&
      l.status !== "cancelled" &&
      l.startDate <= endDate &&
      l.endDate >= startDate,
  );
  if (loanHit) return loanHit;

  // J4: Also prevent booking a loan over an active/requested Use of Collections booking
  const useHit = activeUses.find(
    (u) =>
      u.status !== "completed" &&
      u.status !== "cancelled" &&
      u.startDate <= endDate &&
      u.endDate >= startDate,
  );
  if (useHit) {
    return {
      id: -useHit.id,
      loanNumber: `Use Booking ${useHit.useNumber}`,
      startDate: useHit.startDate,
      endDate: useHit.endDate,
      status: useHit.status,
    };
  }
  return undefined;
}

function isPgUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export async function getArtworkLookupMap(ids: Array<number | null | undefined>) {
  const clean = Array.from(new Set(ids.filter((id): id is number => typeof id === "number" && id > 0)));
  if (clean.length === 0) return new Map<number, { id: number; title: string; accessionNumber: string }>();
  const rows = await db
    .select({
      id: artworksTable.id,
      title: artworksTable.title,
      accessionNumber: artworksTable.accessionNumber,
      objectNumber: artworksTable.objectNumber,
    })
    .from(artworksTable)
    .where(inArray(artworksTable.id, clean));
  return new Map(rows.map((r) => [r.id, { id: r.id, title: r.title, accessionNumber: r.accessionNumber ?? r.objectNumber }]));
}

// --- Object Entry & Object Exit ---
export async function generateNextEntryExitRef(recordType: "entry" | "exit"): Promise<string> {
  const prefix = recordType === "exit" ? "X" : "E";
  // Sequential E1 / X1, or legacy EN-2026-014 / EX-2026-009.
  const pattern = `^${prefix}(?:[A-Z]?-\\d{4}-)?0*(\\d{1,12})$`;
  const [last] = await db
    .select({
      n: sql<string>`coalesce(max((regexp_match(upper(trim(${entryExitsTable.referenceNumber})), ${pattern}))[1]::bigint), 0)`,
    })
    .from(entryExitsTable)
    .where(eq(entryExitsTable.recordType, recordType));
  return `${prefix}${Number(last!.n) + 1}`;
}
