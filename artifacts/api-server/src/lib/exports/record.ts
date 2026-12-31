// What an export may say about a work. Only works with a publication permission
// in force, and only the fields the public catalogue already shows, plus the
// standard description and linked names. Internal notes never leave.
import { and, asc, eq, gt, inArray, sql, type SQL } from "drizzle-orm";
import { db, artworkAuthoritiesTable, artworkDescriptionsTable, artworksTable, authoritiesTable, orgSettingsTable, provenanceEntriesTable } from "@workspace/db";
import { published, publicColumns } from "../publication-policy";
import type { AuthorityKind, AuthorityRole } from "../../../../../lib/authority-roles.mjs";

export type Name = { role: AuthorityRole; kind: AuthorityKind; label: string; uri: string | null };
export type ExportRecord = {
  registerId: string; number: string; title: string; otherTitles: string[]; maker: string; date: string | null;
  period: string | null; place: string | null; classification: string; materials: string; dimensions: string | null;
  heightCm: string | null; widthCm: string | null; depthCm: string | null; edition: string | null; description: string | null;
  creditLine: string | null; rightsUri: string | null; rightsText: string | null; rightsHolder: string | null;
  imageUrl: string | null; names: Name[]; updated: string;
  /** Only the entries a registrar marked for publication. */
  provenance: { owner: string; uri: string | null; method: string; certainty: string; dateFrom: string | null; dateTo: string | null; place: string | null; source: string | null }[];
};
export type ExportSource = { organisation: string; language: string; address: string | null };

export async function exportSource(): Promise<ExportSource> {
  const [settings] = await db.select().from(orgSettingsTable).limit(1);
  return {
    organisation: settings?.organizationName ?? "Collection",
    language: (settings?.language ?? "en").slice(0, 2),
    // Picture links are given only while pictures can be fetched without a key.
    address: settings?.harvestEnabled && settings.publicBaseUrl ? settings.publicBaseUrl.replace(/\/+$/, "") : null,
  };
}

// The record changes when the work, its description or its permission does.
export const changedAt = sql<string>`greatest("artworks".updated_at,
  coalesce((SELECT d.updated_at FROM artwork_descriptions d WHERE d.artwork_id="artworks".id), "artworks".updated_at),
  coalesce((SELECT max(c.updated_at) FROM publication_clearance c WHERE c.artwork_id="artworks".id), "artworks".updated_at))`;
/** Europeana needs a picture that may be shown and a fixed rights statement. */
export const hasPictureAndRights = sql`EXISTS (SELECT 1 FROM artwork_descriptions d WHERE d.artwork_id="artworks".id AND d.rights_uri IS NOT NULL)
  AND EXISTS (SELECT 1 FROM publication_clearance c WHERE c.artwork_id="artworks".id AND c.channel='catalogue_and_image' AND c.media_id IS NOT NULL)`;

export async function readRecords(source: ExportSource, options: { where?: SQL; after?: number; offset?: number; limit: number }) {
  const rows = await db.select({ ...publicColumns, changed: changedAt.as("changed") }).from(artworksTable)
    .where(and(published, options.where, options.after ? gt(artworksTable.id, options.after) : undefined))
    .orderBy(asc(artworksTable.id)).limit(options.limit).offset(options.offset ?? 0);
  const ids = rows.map((row) => row.id);
  const descriptions = ids.length ? await db.select().from(artworkDescriptionsTable).where(inArray(artworkDescriptionsTable.artworkId, ids)) : [];
  // "Associated" names can be private people, such as donors, and stay inside.
  const names = ids.length
    ? await db.select({ artworkId: artworkAuthoritiesTable.artworkId, role: artworkAuthoritiesTable.role, kind: authoritiesTable.kind, label: authoritiesTable.label, uri: authoritiesTable.externalUri })
        .from(artworkAuthoritiesTable).innerJoin(authoritiesTable, eq(authoritiesTable.id, artworkAuthoritiesTable.authorityId))
        .where(and(inArray(artworkAuthoritiesTable.artworkId, ids), sql`${artworkAuthoritiesTable.role} <> 'associated'`))
        .orderBy(asc(artworkAuthoritiesTable.id))
    : [];
  // Ownership history is private unless a person marked the entry for publication.
  const owners = ids.length
    ? await db.select({ artworkId: provenanceEntriesTable.artworkId, owner: provenanceEntriesTable.ownerName, uri: authoritiesTable.externalUri, method: provenanceEntriesTable.method, certainty: provenanceEntriesTable.certainty,
          dateFrom: provenanceEntriesTable.dateFrom, dateTo: provenanceEntriesTable.dateTo, place: provenanceEntriesTable.place, source: provenanceEntriesTable.source })
        .from(provenanceEntriesTable).leftJoin(authoritiesTable, eq(authoritiesTable.id, provenanceEntriesTable.authorityId))
        .where(and(inArray(provenanceEntriesTable.artworkId, ids), eq(provenanceEntriesTable.isPublic, true)))
        .orderBy(asc(provenanceEntriesTable.position), asc(provenanceEntriesTable.id))
    : [];
  const records = rows.map((row): ExportRecord => {
    const d = descriptions.find((entry) => entry.artworkId === row.id);
    return {
      registerId: row.registerId, number: row.accessionNumber ?? row.objectNumber, title: row.title, otherTitles: d?.alternativeTitles ?? [],
      maker: row.artistMaker, date: row.creationDate, period: row.periodCulture, place: row.productionPlace,
      classification: row.classification, materials: row.mediumMaterials, dimensions: row.dimensions,
      heightCm: d?.heightCm ?? null, widthCm: d?.widthCm ?? null, depthCm: d?.depthCm ?? null, edition: d?.editionState ?? null,
      description: row.publicCaption, creditLine: row.creditLine, rightsUri: d?.rightsUri ?? null, rightsText: row.rightsStatement, rightsHolder: row.rightsHolder,
      imageUrl: row.approvedMedia && source.address ? `${source.address}/api/oai/image/${row.registerId}` : null,
      names: names.filter((name) => name.artworkId === row.id).map(({ artworkId: _, ...name }) => name as Name),
      provenance: owners.filter((entry) => entry.artworkId === row.id).map(({ artworkId: _, ...entry }) => entry),
      updated: new Date(row.changed).toISOString().replace(/\.\d{3}Z$/, "Z"),
    };
  });
  return { records, lastId: rows.at(-1)?.id ?? 0 };
}

export const namesIn = (record: ExportRecord, ...roles: AuthorityRole[]) => record.names.filter((name) => roles.includes(name.role));
/** Linked maker records where there are any, else the artist text. */
export const makersOf = (record: ExportRecord): { label: string; uri: string | null; kind: AuthorityKind }[] => {
  const linked = namesIn(record, "maker");
  return linked.length ? linked : record.maker ? [{ label: record.maker, uri: null, kind: "person" }] : [];
};
