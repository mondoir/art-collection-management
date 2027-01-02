import { Router, type IRouter } from "express";
import { METRICS, isMetric } from "../../lib/collection-metrics";
import { formatArtworkRow, locationNames } from "../../lib/artwork-row";
import { pageWindow, pageHeaders } from "../../lib/page-window";
import { vault } from "../../lib/document-policy";
import { historyPage, recentHistory, HISTORY_KINDS, HISTORY_PAGE } from "../../lib/artwork-history";
import { generateNextAccessionNumber } from "../../lib/register-number";
import { and, asc, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { db, artworksTable } from "@workspace/db";
import { GetArtworkParams, ListArtworksQueryParams } from "@workspace/api-zod";
import { published, catalogueColumns } from "../../lib/publication-policy";

const router: IRouter = Router();

// The classifications records actually carry, so that each of them can be filtered.
router.get("/artworks/classifications", async (_req, res, next) => {
  try {
    const rows = await db
      .selectDistinct({ classification: artworksTable.classification })
      .from(artworksTable)
      .where(isNull(artworksTable.deletedAt))
      .orderBy(artworksTable.classification);
    res.json(rows.map((row) => row.classification).filter(Boolean));
  } catch (err) {
    next(err);
  }
});

router.get("/artworks/next-accession", async (req, res, next) => {
  try {
    const rawYear = req.query["year"] ? Number(req.query["year"]) : undefined;
    const accessionNumber = await generateNextAccessionNumber(rawYear);
    res.setHeader("Cache-Control", "no-store");
    res.json({ accessionNumber });
  } catch (err) {
    next(err);
  }
});

router.get("/artworks", async (req, res, next) => {
  try {
    const {limit,offset}=pageWindow(req,500,2000);
    const queryParsed = ListArtworksQueryParams.safeParse({...req.query,limit,offset});
    const filters = queryParsed.success ? queryParsed.data : {};

    const conditions = [isNull(artworksTable.deletedAt)];
    const show = req.query["show"];
    if (show !== undefined) {
      if (!isMetric(show)) {
        res.status(400).json({ error: "Unknown collection figure.", code: "INVALID_FILTER" });
        return;
      }
      conditions.push(METRICS[show]);
    }

    if (filters.status === "in_transit") {
      // Works in transit keep their custody status. Their place says they are on the way.
      conditions.push(sql`${artworksTable.currentLocationId} IN (SELECT id FROM locations WHERE location_type = 'transit')`);
    } else if (filters.status && filters.status !== "all") {
      conditions.push(eq(artworksTable.status, filters.status));
    }
    if (filters.classification && filters.classification !== "all") {
      conditions.push(eq(artworksTable.classification, filters.classification));
    }
    if (filters.conditionGrade && filters.conditionGrade !== "all") {
      conditions.push(eq(artworksTable.conditionGrade, filters.conditionGrade));
    }
    if (typeof filters.locationId === "number") {
      conditions.push(eq(artworksTable.currentLocationId, filters.locationId));
    }
    if (filters.search && filters.search.trim().length > 0) {
      const term = `%${filters.search.trim()}%`;
      conditions.push(
        or(
          ilike(artworksTable.accessionNumber, term),
          ilike(artworksTable.objectNumber, term),
          ilike(artworksTable.otherNumbers, term),
          ilike(artworksTable.title, term),
          ilike(artworksTable.artistMaker, term),
          ilike(artworksTable.mediumMaterials, term),
          ilike(artworksTable.publicSlug,term),ilike(artworksTable.rightsStatement,term),
        )!,
      );
    }

    const canViewValuations = Boolean(req.operator?.permissions.canViewValuations);

    const [[countRow], rows] = await Promise.all([
      db
        .select({ total: sql<number>`count(*)::int`,published:sql<number>`count(*) FILTER(WHERE ${published})::int` })
        .from(artworksTable)
        .where(and(...conditions)),
      db
        .select(catalogueColumns)
        .from(artworksTable)
        .where(and(...conditions))
        .orderBy(desc(artworksTable.createdAt), desc(artworksTable.id))
        .limit(limit)
        .offset(offset),
    ]);

    const total = countRow?.total ?? rows.length;
    pageHeaders(res,total,offset,rows.length);
    res.setHeader('X-Published-Count',String(countRow?.published??0));
    const locMap = await locationNames(
      rows.flatMap((r) => [r.normalLocationId, r.currentLocationId]),
    );

    res.json(rows.map((r) => formatArtworkRow(r, locMap, canViewValuations)));
  } catch (err) {
    next(err);
  }
});

router.get("/artworks/:id", async (req, res, next) => {
  try {
    const params = GetArtworkParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid artwork ID." });
      return;
    }

    const [artwork] = await db
      .select(catalogueColumns)
      .from(artworksTable)
      .where(and(eq(artworksTable.id, params.data.id), isNull(artworksTable.deletedAt)))
      .limit(1);

    if (!artwork) {
      res.status(404).json({ error: "Artwork record not found." });
      return;
    }

    const canViewValuations = Boolean(req.operator?.permissions.canViewValuations);

    const locMap = await locationNames([artwork.normalLocationId, artwork.currentLocationId]);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({
      documents: await vault(req, { artworkId: artwork.id }),
      ...formatArtworkRow(artwork, locMap, canViewValuations),
      ...(await recentHistory(req, artwork)),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/artworks/:id/history/:kind", async (req, res, next) => {
  try {
    const params = GetArtworkParams.safeParse(req.params);
    const kind = HISTORY_KINDS.find((k) => k === req.params["kind"]);
    if (!params.success || !kind) {
      res.status(400).json({ error: "Unknown artwork history." });
      return;
    }
    const [artwork] = await db
      .select({ id: artworksTable.id, title: artworksTable.title, accessionNumber: artworksTable.accessionNumber })
      .from(artworksTable)
      .where(and(eq(artworksTable.id, params.data.id), isNull(artworksTable.deletedAt)))
      .limit(1);
    if (!artwork) {
      res.status(404).json({ error: "Artwork record not found." });
      return;
    }
    const { limit, offset } = pageWindow(req, HISTORY_PAGE, 250);
    const page = await historyPage(req, artwork, kind, limit, offset);
    pageHeaders(res, page.total, offset, page.rows.length);
    res.json(page.rows);
  } catch (err) {
    next(err);
  }
});

// Location lookup: list every active object currently assigned to a specific location
router.get("/locations/:id/artworks", async (req, res, next) => {
  try {
    const locId = Number(req.params["id"]);
    if (!Number.isInteger(locId) || locId <= 0) {
      res.status(400).json({ error: "Invalid location ID." });
      return;
    }
    const { limit, offset } = pageWindow(req, 100, 250);
    const held = and(eq(artworksTable.currentLocationId, locId), isNull(artworksTable.deletedAt));
    const rows = await db
      .select()
      .from(artworksTable)
      .where(held)
      .orderBy(asc(artworksTable.objectNumber), asc(artworksTable.id))
      .limit(limit)
      .offset(offset);
    pageHeaders(res, await db.$count(artworksTable, held), offset, rows.length);
    const locMap = await locationNames([locId]);
    const canViewValuations = Boolean(req.operator?.permissions.canViewValuations);
    res.json(rows.map((r) => formatArtworkRow(r, locMap, canViewValuations)));
  } catch (err) {
    next(err);
  }
});

export default router;
