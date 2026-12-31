// What a printed label carries, and what a scanned code refers to. Labels identify
// only: no value, location or personal data is returned or encoded.
import { Router, type IRouter } from "express";
import { and, asc, inArray, isNull, or, sql } from "drizzle-orm";
import { db, artworksTable, locationsTable } from "@workspace/db";
import { readScan } from "../../../../lib/scan-code.mjs";

const router: IRouter = Router();
export const MAX_LABELS = 500;

const objectFields = {
  id: artworksTable.id,
  number: sql<string>`coalesce(${artworksTable.accessionNumber}, ${artworksTable.objectNumber})`,
  title: artworksTable.title,
  artist: artworksTable.artistMaker,
};
const locationFields = { id: locationsTable.id, number: locationsTable.code, title: locationsTable.name };
// A borrower's site is not one of our shelves: it takes no label and no scan.
const ownLocation = and(isNull(locationsTable.deletedAt), sql`${locationsTable.locationType} <> 'external_loan'`);

/** "3,7,9" as numbers, or null when it is not a short list of positive integers. */
function ids(value: unknown): number[] | null {
  if (typeof value !== "string" || !/^\d{1,9}(,\d{1,9})*$/.test(value)) return null;
  const list = [...new Set(value.split(",").map(Number))];
  return list.length <= MAX_LABELS && list.every((id) => id > 0) ? list : null;
}

router.get("/labels/objects", async (req, res, next) => {
  try {
    const list = ids(req.query["ids"]);
    if (!list) return void res.status(400).json({ error: "Choose between 1 and 500 records to label." });
    res.json(await db.select(objectFields).from(artworksTable)
      .where(and(inArray(artworksTable.id, list), isNull(artworksTable.deletedAt))).orderBy(asc(artworksTable.id)));
  } catch (err) {
    next(err);
  }
});

router.get("/labels/locations", async (_req, res, next) => {
  try {
    res.json(await db.select(locationFields).from(locationsTable).where(ownLocation).orderBy(asc(locationsTable.code)).limit(5000));
  } catch (err) {
    next(err);
  }
});

router.get("/scan", async (req, res, next) => {
  try {
    const scan = readScan(req.query["code"]);
    if (!scan) return void res.status(400).json({ error: "That code cannot be read." });
    const objects = await db.select(objectFields).from(artworksTable).where(and(
      isNull(artworksTable.deletedAt),
      or(sql`lower(${artworksTable.objectNumber}) = lower(${scan})`, sql`lower(${artworksTable.accessionNumber}) = lower(${scan})`),
    )).limit(5);
    // A label printed before a renumbering still finds its object.
    if (!objects.length)
      objects.push(...await db.select(objectFields).from(artworksTable).where(and(
        isNull(artworksTable.deletedAt),
        sql`lower(${`previous: ${scan}`}) = any(string_to_array(lower(${artworksTable.otherNumbers}), '; '))`,
      )).limit(5));
    const locations = await db.select(locationFields).from(locationsTable)
      .where(and(ownLocation, sql`lower(${locationsTable.code}) = lower(${scan})`)).limit(5);
    res.json({ matches: [
      ...objects.map(({ id, number, title }) => ({ type: "object" as const, id, number, title })),
      ...locations.map((l) => ({ type: "location" as const, ...l })),
    ] });
  } catch (err) {
    next(err);
  }
});

export default router;
