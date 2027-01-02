import { inArray } from "drizzle-orm";
import { db, artworksTable, locationsTable } from "@workspace/db";
import type { Tx } from "./publication-policy";

type Id = number | null | undefined;
/** "Code - Name" for the given locations only. */
export async function locationNames(ids: Id[], tx: Tx | typeof db = db) {
  const wanted = [...new Set(ids.filter((id): id is number => !!id && id > 0))];
  if (!wanted.length) return new Map<number, string>();
  const rows = await tx
    .select({
      id: locationsTable.id,
      code: locationsTable.code,
      name: locationsTable.name,
      locationType: locationsTable.locationType,
    })
    .from(locationsTable)
    .where(inArray(locationsTable.id, wanted));
  return new Map(rows.map((l) => [l.id, l.locationType === "external_loan" ? l.name : `${l.code} - ${l.name}`]));
}
/** The catalogue view of an artwork, without what the role may not read. */
export function formatArtworkRow(
  row: typeof artworksTable.$inferSelect,
  locMap: Map<number, string>,
  canViewValuations = true,
) {
  const {ownerReturn:_ownerReturn,custodyRecord: _privateEvidence,disposalRequest:_pendingDisposal,...catalogue}=row;
  return {
    ...catalogue,
    ...(!canViewValuations?{acquisitionSource:null,acquisitionDate:null,acquisitionMethod:null}:{}),
    // G10: Return accessionNumber as-is (null for non-accessioned objects) alongside objectNumber
    accessionNumber: row.accessionNumber ?? null,
    objectNumber: row.objectNumber,
    isAccessioned: Boolean(row.accessionNumber && row.numberType === "accession"),
    valuationAed: canViewValuations ? row.valuationAed : null,
    valuationCurrency: canViewValuations ? row.valuationCurrency : null,
    insurancePolicyRef: canViewValuations ? row.insurancePolicyRef : null,
    normalLocationName: row.normalLocationId ? (locMap.get(row.normalLocationId) ?? null) : null,
    currentLocationName: row.currentLocationId ? (locMap.get(row.currentLocationId) ?? null) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
