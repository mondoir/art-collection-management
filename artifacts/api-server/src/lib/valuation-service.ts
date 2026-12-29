import { and, desc, eq, inArray, lte } from "drizzle-orm";
import { artworksTable, valuationsTable, type db as DbType } from "@workspace/db";
import { today } from "./calendar-date";

type Tx = Parameters<Parameters<typeof DbType.transaction>[0]>[0];

export const WITHDRAWAL_VALUATION_TYPE = "valuation_withdrawn" as const;

export function isWithdrawalValuation(row: { valuationType?: string | null }): boolean {
  return row.valuationType === WITHDRAWAL_VALUATION_TYPE;
}

/**
 * MCM-073-06: Deterministically lock artwork rows in ascending ID order inside an active transaction
 * so concurrent valuation inserts, catalogue edits, imports, and rollbacks cannot race on the
 * derived artworks.valuationAed / artworks.valuationCurrency projection.
 */
export async function lockArtworkRows(tx: Tx, artworkIds: number[]): Promise<void> {
  const uniqueSorted = Array.from(new Set(artworkIds.filter((id) => Number.isInteger(id) && id > 0))).sort(
    (a, b) => a - b,
  );
  if (uniqueSorted.length === 0) return;
  await tx
    .select({ id: artworksTable.id })
    .from(artworksTable)
    .where(inArray(artworksTable.id, uniqueSorted))
    .orderBy(artworksTable.id)
    .for("update");
}

/**
 * MCM-073-06: Authoritative single-source projection from valuationsTable -> artworks.
 * Caller MUST hold a FOR UPDATE lock on artworkId inside `tx` (via lockArtworkRows).
 */
export async function syncArtworkValuationProjection(
  tx: Tx,
  artworkId: number,
  fallback?: { amountAed: string | null; currency: string } | null,
): Promise<{ amountAed: string | null; currency: string } | null> {
  const todayIso = today();
  // MCM-075-02: Only effective valuations (valuationDate <= today) project onto the current catalogue record;
  // future-dated scheduled appraisals remain in history without prematurely overwriting current value.
  const [latestVal] = await tx
    .select({
      amountAed: valuationsTable.amountAed,
      currency: valuationsTable.currency,
      valuationType: valuationsTable.valuationType,
    })
    .from(valuationsTable)
    .where(and(eq(valuationsTable.artworkId, artworkId), lte(valuationsTable.valuationDate, todayIso)))
    .orderBy(desc(valuationsTable.valuationDate), desc(valuationsTable.id))
    .limit(1);

  if (latestVal) {
    // MCM-074-03 & MCM-075-02: Explicit withdrawal records project valuationAed -> null while genuine
    // 0.0000 appraisals (valuationType !== "valuation_withdrawn") project as "0.0000".
    const projectedAmount = isWithdrawalValuation(latestVal) ? null : latestVal.amountAed;
    await tx
      .update(artworksTable)
      .set({
        valuationAed: projectedAmount,
        valuationCurrency: latestVal.currency,
        updatedAt: new Date(),
      })
      .where(eq(artworksTable.id, artworkId));
    return { amountAed: projectedAmount, currency: latestVal.currency };
  }

  if (fallback) {
    await tx
      .update(artworksTable)
      .set({
        valuationAed: fallback.amountAed,
        valuationCurrency: fallback.currency,
        updatedAt: new Date(),
      })
      .where(eq(artworksTable.id, artworkId));
    return fallback;
  }

  return null;
}

/**
 * MCM-074-03: Explicit valuation withdrawal marker in valuationsTable so clearing a catalogue
 * valuation never leaves stale history disagreeing with artworks.valuationAed = null.
 */
export async function recordCatalogueValuationWithdrawal(
  tx: Tx,
  opts: {
    artworkId: number;
    currency: string;
    operatorName: string;
    notes?: string;
  },
): Promise<void> {
  const todayIso = today();
  await tx.insert(valuationsTable).values({
    artworkId: opts.artworkId,
    valuationType: "valuation_withdrawn",
    amountAed: "0.0000",
    currency: opts.currency,
    valuerName: opts.operatorName,
    valuationDate: todayIso,
    notes: opts.notes ?? "Catalogue valuation withdrawn by authorized operator.",
  });
}

/**
 * MCM-075-02: Record an initial catalogue valuation event atomically on artwork creation when a
 * monetary valuation is provided at intake/cataloguing, binding catalogue and valuation history
 * across all lifecycle entry points.
 */
export async function recordInitialCatalogueValuation(
  tx: Tx,
  opts: {
    artworkId: number;
    amountAed: string;
    currency: string;
    operatorName: string;
    valuationDate?: string;
    notes?: string;
  },
): Promise<void> {
  const effectiveDate = opts.valuationDate ?? today();
  await tx.insert(valuationsTable).values({
    artworkId: opts.artworkId,
    valuationType: "initial_catalogue",
    amountAed: opts.amountAed,
    currency: opts.currency,
    valuerName: opts.operatorName,
    valuationDate: effectiveDate,
    notes: opts.notes ?? "Initial catalogue valuation recorded at object creation.",
  });
}

/**
 * MCM-073-06: When an authorized operator updates valuation on an artwork dossier directly,
 * record a corresponding authoritative valuation history entry in valuationsTable inside the
 * same transaction so current artwork valuation never diverges from valuation history.
 */
export async function recordCatalogueValuationHistory(
  tx: Tx,
  opts: {
    artworkId: number;
    amountAed: string;
    currency: string;
    operatorName: string;
    notes?: string;
  },
): Promise<void> {
  const todayIso = today();
  await tx.insert(valuationsTable).values({
    artworkId: opts.artworkId,
    valuationType: "internal_revaluation",
    amountAed: opts.amountAed,
    currency: opts.currency,
    valuerName: opts.operatorName,
    valuationDate: todayIso,
    notes: opts.notes ?? "Recorded via authorized artwork catalogue valuation update.",
  });
}
