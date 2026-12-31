// Validation and shared reads for people, organisations, places and terms.
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { artworkAuthoritiesTable, provenanceEntriesTable, authoritiesTable, type AuthorityRow } from "@workspace/db";
import { AUTHORITY_KINDS, nameKey, type AuthorityKind } from "../../../../lib/authority-roles.mjs";
import type { Tx } from "./publication-policy";

export const authorityRefused = (statusCode: number, code: string, message: string, extra?: unknown) =>
  Object.assign(new Error(message), { statusCode, code, ...(extra ? { details: extra } : {}) });

export const view = (row: AuthorityRow) => ({
  id: row.id, kind: row.kind as AuthorityKind, label: row.label, detail: row.detail, otherNames: row.otherNames,
  broaderId: row.broaderId, externalUri: row.externalUri, note: row.note, mergedIntoId: row.mergedIntoId,
  archived: !!row.deletedAt, updatedAt: row.updatedAt.toISOString(),
});

/** One writer at a time, so two people cannot record the same name past each other. */
export const lockAuthorities = (tx: Tx) => tx.execute(sql`SELECT pg_advisory_xact_lock(743127611)`);

function text(value: unknown, limit: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > limit) throw authorityRefused(400, "VALIDATION_ERROR", "A field is too long or is not text.");
  return value.normalize("NFC").trim() || null;
}

/** Each name once, as first written; spacing and case do not make another name. */
export function uniqueNames(names: (string | null)[], preferred: string) {
  const kept = new Map<string, string>();
  for (const name of names) {
    const tidy = name?.replace(/\s+/g, " ");
    if (tidy && nameKey(tidy) !== nameKey(preferred) && !kept.has(nameKey(tidy))) kept.set(nameKey(tidy), tidy);
  }
  return [...kept.values()];
}

export function fields(body: Record<string, unknown>, before?: AuthorityRow) {
  const pick = <T>(key: string, read: (value: unknown) => T, otherwise: T) => (body[key] === undefined ? otherwise : read(body[key]));
  const kind = (before?.kind ?? body["kind"]) as AuthorityKind;
  if (!AUTHORITY_KINDS.includes(kind)) throw authorityRefused(400, "VALIDATION_ERROR", "Choose what kind of record this is.");
  const label = pick("label", (v) => text(v, 200), before?.label ?? null);
  if (!label) throw authorityRefused(400, "VALIDATION_ERROR", "Enter the preferred name.");
  const otherNames = pick("otherNames", (v) => {
    if (!Array.isArray(v) || v.length > 50) throw authorityRefused(400, "VALIDATION_ERROR", "Enter at most 50 other names.");
    return uniqueNames(v.map((name) => text(name, 200)), label);
  }, before?.otherNames ?? []);
  const externalUri = pick("externalUri", (v) => text(v, 500), before?.externalUri ?? null);
  if (externalUri && !/^https?:\/\/[^\s]+$/i.test(externalUri)) throw authorityRefused(400, "VALIDATION_ERROR", "The reference link must start with http:// or https://.");
  const broaderId = pick("broaderId", (v) => {
    if (v === null || v === "") return null;
    if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) throw authorityRefused(400, "VALIDATION_ERROR", "Choose the broader record from the list.");
    return v;
  }, before?.broaderId ?? null);
  if (broaderId && kind !== "place" && kind !== "term") throw authorityRefused(400, "VALIDATION_ERROR", "Only places and terms have a broader record.");
  return { kind, label, detail: pick("detail", (v) => text(v, 200), before?.detail ?? null), otherNames, externalUri, broaderId,
    note: pick("note", (v) => text(v, 2000), before?.note ?? null) };
}
export type AuthorityFields = ReturnType<typeof fields>;

/** A record sharing a name must be chosen, or told apart by a different detail. */
export async function checkNamesakes(tx: Tx, next: AuthorityFields, separate: unknown, id = 0) {
  const names = new Set([next.label, ...next.otherNames].map(nameKey));
  const others = await tx.select().from(authoritiesTable)
    .where(and(eq(authoritiesTable.kind, next.kind), isNull(authoritiesTable.deletedAt), ne(authoritiesTable.id, id)));
  const same = others.filter((row) => [row.label, ...row.otherNames].some((name) => names.has(nameKey(name))));
  if (!same.length) return;
  const found = same.slice(0, 10).map(view);
  if (separate !== true) throw authorityRefused(409, "AUTHORITY_CHOICE_REQUIRED", "A record with this name is already on file. Use it, or record a separate one.", found);
  if (!next.detail || same.some((row) => nameKey(row.detail) === nameKey(next.detail)))
    throw authorityRefused(400, "AUTHORITY_DETAIL_REQUIRED", "Give a detail, such as dates or region, that tells this record apart.", found);
}

/** The broader record exists, is of the same kind, and does not lead back here. */
export async function checkBroader(tx: Tx, next: AuthorityFields, id = 0) {
  let at = next.broaderId;
  for (let steps = 0; at; steps++) {
    if (at === id || steps > 50) throw authorityRefused(400, "VALIDATION_ERROR", "A record cannot sit under itself.");
    const [row] = await tx.select().from(authoritiesTable).where(eq(authoritiesTable.id, at));
    if (!row || row.kind !== next.kind || (steps === 0 && row.deletedAt)) throw authorityRefused(400, "VALIDATION_ERROR", "Choose the broader record from the list.");
    at = row.broaderId;
  }
}

export async function usable(tx: Tx, id: number) {
  const [row] = await tx.select().from(authoritiesTable).where(eq(authoritiesTable.id, id)).for("share");
  if (!row || row.deletedAt) throw authorityRefused(404, "AUTHORITY_NOT_FOUND", "Choose a record from the list.");
  return row;
}

export const linkCount = async (tx: Tx, id: number) =>
  Number((await tx.select({ n: sql<number>`count(*)` }).from(artworkAuthoritiesTable).where(eq(artworkAuthoritiesTable.authorityId, id)))[0]!.n) +
  Number((await tx.select({ n: sql<number>`count(*)` }).from(provenanceEntriesTable).where(eq(provenanceEntriesTable.authorityId, id)))[0]!.n);