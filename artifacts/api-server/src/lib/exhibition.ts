// Validation and shared reads for exhibitions.
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db, exhibitionsTable, exhibitionVenuesTable, locationsTable } from "@workspace/db";
import { isCalendarDate, today } from "./calendar-date";
import type { Tx } from "./publication-policy";

export const exhibitionRefused = (statusCode: number, code: string, message: string) =>
  Object.assign(new Error(message), { statusCode, code });

export function text(value: unknown, limit: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > limit) throw exhibitionRefused(400, "VALIDATION_ERROR", "A field is too long or is not text.");
  return value.normalize("NFC").trim() || null;
}

type ExhibitionRow = typeof exhibitionsTable.$inferSelect;
type VenueRow = typeof exhibitionVenuesTable.$inferSelect;

export function exhibitionFields(body: Record<string, unknown>, before?: ExhibitionRow) {
  const pick = (key: "title" | "organiser" | "summary", limit: number) => (body[key] === undefined ? (before?.[key] ?? null) : text(body[key], limit));
  const title = pick("title", 300);
  if (!title) throw exhibitionRefused(400, "VALIDATION_ERROR", "Enter the exhibition title.");
  return { title, organiser: pick("organiser", 300), summary: pick("summary", 4000),
    cancelled: typeof body["cancelled"] === "boolean" ? body["cancelled"] : (before?.cancelled ?? false) };
}

function date(value: unknown): string | null {
  const day = text(value, 10);
  if (day && !isCalendarDate(day)) throw exhibitionRefused(400, "VALIDATION_ERROR", "Enter dates as real calendar days.");
  return day;
}

export async function venueFields(tx: Tx, body: Record<string, unknown>) {
  const name = text(body["name"], 300);
  if (!name) throw exhibitionRefused(400, "VALIDATION_ERROR", "Enter the venue name.");
  const opensOn = date(body["opensOn"]), closesOn = date(body["closesOn"]);
  if (opensOn && closesOn && closesOn < opensOn) throw exhibitionRefused(400, "VALIDATION_ERROR", "A venue cannot close before it opens.");
  const locationId = body["locationId"] == null || body["locationId"] === "" ? null : Number(body["locationId"]);
  if (locationId !== null) {
    const [place] = Number.isInteger(locationId) && locationId > 0
      ? await tx.select({ id: locationsTable.id }).from(locationsTable).where(and(eq(locationsTable.id, locationId), isNull(locationsTable.deletedAt)))
      : [];
    if (!place) throw exhibitionRefused(400, "VALIDATION_ERROR", "Choose a storage or display location from the list.");
  }
  return { name, city: text(body["city"], 200), locationId, opensOn, closesOn };
}

export type ExhibitionState = "cancelled" | "open" | "upcoming" | "past";

/** On view somewhere today; otherwise still to come, or over. No dates yet is still to come. */
export function stateOf(row: Pick<ExhibitionRow, "cancelled">, venues: Pick<VenueRow, "opensOn" | "closesOn">[], day = today()): ExhibitionState {
  if (row.cancelled) return "cancelled";
  if (venues.some((v) => v.opensOn && v.opensOn <= day && (!v.closesOn || v.closesOn >= day))) return "open";
  return venues.length && venues.every((v) => v.closesOn && v.closesOn < day) ? "past" : "upcoming";
}

export const venuesOf = async (ids: number[]) =>
  ids.length
    ? db.select().from(exhibitionVenuesTable).where(inArray(exhibitionVenuesTable.exhibitionId, ids))
        .orderBy(asc(exhibitionVenuesTable.opensOn), asc(exhibitionVenuesTable.id))
    : [];

export const view = (row: ExhibitionRow, venues: VenueRow[]) => {
  const own = venues.filter((v) => v.exhibitionId === row.id);
  return {
    id: row.id, title: row.title, organiser: row.organiser, summary: row.summary, cancelled: row.cancelled,
    archived: !!row.deletedAt, updatedAt: row.updatedAt.toISOString(), state: stateOf(row, own),
    venues: own.map((v) => ({ id: v.id, name: v.name, city: v.city, locationId: v.locationId, opensOn: v.opensOn, closesOn: v.closesOn })),
  };
};

/** The exhibition, locked for a change to it or to what it holds. */
export async function lockExhibition(tx: Tx, id: number) {
  const [row] = await tx.select().from(exhibitionsTable).where(eq(exhibitionsTable.id, id)).for("update");
  if (!row) throw exhibitionRefused(404, "EXHIBITION_NOT_FOUND", "Choose an exhibition from the list.");
  return row;
}

export async function changeable(tx: Tx, id: number) {
  const row = await lockExhibition(tx, id);
  if (row.deletedAt) throw exhibitionRefused(409, "EXHIBITION_ARCHIVED", "This exhibition is archived. Restore it first.");
  return row;
}
