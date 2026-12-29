import {mediaAdmission} from "../lib/media-admission";
import {metadata,derivative} from "../lib/media-derivatives";
import {embeddedPage} from "../lib/media-derivatives";
import {published,publicColumns} from '../lib/publication-policy';
import {publicApiLimiter,verifyPublicApiKey} from './publishing-keys';
import {publishingAdminRouter} from './publishing-keys';
export {publishingAdminRouter};
import { Router, type IRouter, type Request } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, artworksTable, orgSettingsTable, mediaAssetsTable } from "@workspace/db";
export const publishingPublicRouter:IRouter=Router();
function escapeXml(str: string | null | undefined): string {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function resolvePublicOrigin(req: Request, configuredBaseUrl?: string | null): string {
  if (configuredBaseUrl && configuredBaseUrl.trim().length > 0) {
    return configuredBaseUrl.trim().replace(/\/+$/, "");
  }
  const proto = req.protocol || "https";
  const host = req.get("host") || "";
  return host ? `${proto}://${host}` : "";
}

function toPublicArtwork(
  a: typeof artworksTable.$inferSelect & {approvedMedia:number|null},
  origin: string,
  embeddedBase64?: { mimeType: string; displayDataBase64: string; thumbDataBase64: string } | null,
) {
  const imageEndpoint = `/api/v1/public/artworks/${a.publicSlug || a.id}/image`;
  const resolvedImageUrl = origin ? `${origin}${imageEndpoint}` : imageEndpoint;

  return {
    id: a.id,
    slug: a.publicSlug || String(a.id),
    accessionNumber: a.accessionNumber,
    title: a.title,
    artistMaker: a.artistMaker,
    creationDate: a.creationDate,
    periodCulture: a.periodCulture,
    classification: a.classification,
    mediumMaterials: a.mediumMaterials,
    dimensions: a.dimensions,
    briefDescription: a.publicCaption || null,
    creditLine: a.creditLine,
    rightsStatement: a.rightsStatement || "All Rights Reserved",
    rightsHolder: a.rightsHolder || null,
    rightsExpiryDate: a.rightsExpiryDate || null,
    imageUrl: a.approvedMedia ? resolvedImageUrl : null,
    imageDelivery: !a.approvedMedia?null:{
      mode: origin ? "public_proxy_or_sync" : "sync_via_api",
      authenticatedImageEndpoint: resolvedImageUrl,
      supportsBase64Sync: true,
    },
    ...(embeddedBase64
      ? {
          imageBase64: {
            mimeType: embeddedBase64.mimeType,
            display: `data:${embeddedBase64.mimeType};base64,${embeddedBase64.displayDataBase64}`,
            thumb: `data:${embeddedBase64.mimeType};base64,${embeddedBase64.thumbDataBase64}`,
          },
        }
      : {}),
    status: a.status,
    updatedAt: a.updatedAt.toISOString(),
    schemaOrg: {
      "@context": "https://schema.org",
      "@type": "VisualArtwork",
      identifier: a.accessionNumber,
      name: a.title,
      creator: { "@type": "Person", name: a.artistMaker },
      dateCreated: a.creationDate,
      artform: a.classification,
      artMedium: a.mediumMaterials,
      // R07: Never expose internal briefDescription in public schema.org JSON-LD
      description: a.publicCaption || null,
      image: a.approvedMedia ? resolvedImageUrl : null,
      copyrightNotice: a.rightsStatement || "All Rights Reserved",
    },
  };
}

publishingPublicRouter.get(
  "/v1/public/manifest",
  publicApiLimiter,
  verifyPublicApiKey("read:manifest"),
  async (_req, res, next) => {
    try {
      const [settings] = await db.select().from(orgSettingsTable).limit(1);
      const [stats] = await db
        .select({count:sql<number>`count(*)::int`})
        .from(artworksTable)
        .where(published);

      res.json({
        schema: "mondoir-collection-v1",
        formats: ["json", "dublin-core-xml"],
        organization: settings?.organizationName ?? "Collection",
        portalTitle: settings?.publicPortalTitle ?? "Public Collection",
        description: settings?.publicPortalDescription ?? "",
        publishedCount: stats?.count??0,
        endpoints: {
          artworksJson: "/api/v1/public/artworks",
          artworksDublinCoreXml: "/api/v1/public/artworks?format=xml",
          artworkDetail: "/api/v1/public/artworks/:slugOrId",
        },
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  },
);

publishingPublicRouter.get(
  "/v1/public/artworks",
  publicApiLimiter,
  verifyPublicApiKey("read:artworks"),
  async (req, res, next) => {
    try {
      const rawLimit = Number(req.query["limit"]);
      const rawOffset = Number(req.query["offset"]);
      const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.trunc(rawLimit))) : 50;
      const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;

      const includeImages = String(req.query["includeImages"] || "").toLowerCase() === "base64";
      const keyScopes = ((req as unknown as { apiKeyScopes?: string[] }).apiKeyScopes ?? []);
      const hasMediaScope =
        keyScopes.includes("*") || keyScopes.includes("read:all") || keyScopes.includes("read:media");
      if (includeImages && !hasMediaScope) {
        res.status(403).json({
          error: "Embedding image bytes (?includeImages=base64) requires the 'read:media' API key scope.",
          code: "FORBIDDEN_SCOPE",
        });
        return;
      }
      // FRESH-12: Bound bulk inline Base64 image responses to prevent multi-GB heap exhaustion
      const MAX_INLINE_IMAGE_ITEMS = 25;
      if (includeImages && Number.isFinite(rawLimit) && Math.trunc(rawLimit) > MAX_INLINE_IMAGE_ITEMS) {
        res.status(413).json({
          error: `Requests with ?includeImages=base64 are limited to at most ${MAX_INLINE_IMAGE_ITEMS} artworks per page (16 MiB aggregate budget). Paginate with ?limit=${MAX_INLINE_IMAGE_ITEMS}&offset=... or fetch images individually.`,
          code: "PAYLOAD_TOO_LARGE",
        });
        return;
      }
      const effectiveLimit = includeImages ? Math.min(limit, MAX_INLINE_IMAGE_ITEMS) : limit;

      // R07 + F09: Filter uncleared and expired rights in SQL BEFORE limit/offset so pagination counts stay exact
      const [[settings], clearedRows] = await Promise.all([
        db.select().from(orgSettingsTable).limit(1),
        db
          .select(publicColumns)
          .from(artworksTable)
          .where(published)
          .orderBy(desc(artworksTable.updatedAt), desc(artworksTable.id))
          .limit(effectiveLimit)
          .offset(offset),
      ]);

      const origin = resolvePublicOrigin(req, settings?.publicBaseUrl);
      const format = String(req.query["format"] || "json").toLowerCase();

      if (format === "xml" || format === "dublin-core") {
        const itemsXml = clearedRows
          .map(
            (a) => `  <record>
    <dc:identifier>${escapeXml(a.accessionNumber)}</dc:identifier>
    <dc:title>${escapeXml(a.title)}</dc:title>
    <dc:creator>${escapeXml(a.artistMaker)}</dc:creator>
    <dc:date>${escapeXml(a.creationDate)}</dc:date>
    <dc:type>${escapeXml(a.classification)}</dc:type>
    <dc:format>${escapeXml(a.mediumMaterials)}</dc:format>
    <dc:description>${escapeXml(a.publicCaption || "")}</dc:description>
    <dc:rights>${escapeXml(a.rightsStatement || "All Rights Reserved")}</dc:rights>
  </record>`,
          )
          .join("\n");

        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<collection xmlns:dc="http://purl.org/dc/elements/1.1/" schema="mondoir-collection-v1" count="${clearedRows.length}">
${itemsXml}
</collection>`;

        res.setHeader("Content-Type", "application/xml; charset=utf-8");
        res.send(xml);
        return;
      }

      const page=includeImages?await embeddedPage(clearedRows,await mediaAdmission(req,res)):null;
      res.json({
        schema: "mondoir-collection-v1",
        count: clearedRows.length,
        limit: effectiveLimit,
        offset,
        ...page?.info,
        items: clearedRows.map((r) => toPublicArtwork(r, origin, page?.mediaMap.get(r.id)??null)),
      });
    } catch (err) {
      next(err);
    }
  },
);

async function findPublishedArtworkBySlugOrId(slugOrId: string) {
  const isPureNumeric = /^\d+$/.test(slugOrId);
  const identity=isPureNumeric?eq(artworksTable.id,Number(slugOrId)):eq(artworksTable.publicSlug,slugOrId);
  const [artwork]=await db.select(publicColumns).from(artworksTable).where(and(identity,published)).limit(1);
  return artwork;
}

publishingPublicRouter.get(
  "/v1/public/artworks/:slugOrId/image",
  publicApiLimiter,
  verifyPublicApiKey("read:media"),
  async (req, res, next) => {
    try {
      const slugOrId = String(req.params["slugOrId"] || "").trim();
      const variant = String(req.query["variant"] || "display") === "thumb" ? "thumb" : "display";
      const artwork = await findPublishedArtworkBySlugOrId(slugOrId);

      if (!artwork || !artwork.approvedMedia) {
        res.status(404).json({ error: "Published artwork not found." });
        return;
      }

      const signal=await mediaAdmission(req,res,true);
      const [media] = await db
        .select(metadata)
        .from(mediaAssetsTable)
        .where(and(eq(mediaAssetsTable.artworkId, artwork.id),eq(mediaAssetsTable.id,artwork.approvedMedia!)))
        .orderBy(desc(mediaAssetsTable.createdAt))
        .limit(1);

      if (!media) {
        res.status(404).json({ error: "No image derivative found for this published artwork." });
        return;
      }

      const buf = await derivative(media,variant,signal);
      res.setHeader("Content-Type", media.mimeType);
      res.setHeader("Content-Length", String(buf.length));
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(buf);
    } catch (err) {
      next(err);
    }
  },
);

publishingPublicRouter.get(
  "/v1/public/artworks/:slugOrId",
  publicApiLimiter,
  verifyPublicApiKey("read:artworks"),
  async (req, res, next) => {
    try {
      const slugOrId = String(req.params["slugOrId"] || "").trim();
      const includeImages = String(req.query["includeImages"] || "").toLowerCase() === "base64";
      const keyScopes = ((req as unknown as { apiKeyScopes?: string[] }).apiKeyScopes ?? []);
      const hasMediaScope =
        keyScopes.includes("*") || keyScopes.includes("read:all") || keyScopes.includes("read:media");
      if (includeImages && !hasMediaScope) {
        res.status(403).json({
          error: "Embedding image bytes (?includeImages=base64) requires the 'read:media' API key scope.",
          code: "FORBIDDEN_SCOPE",
        });
        return;
      }

      const [[settings], artwork] = await Promise.all([
        db.select().from(orgSettingsTable).limit(1),
        findPublishedArtworkBySlugOrId(slugOrId),
      ]);

      if (!artwork) {
        res.status(404).json({ error: "Published artwork not found." });
        return;
      }

      const page=includeImages&&artwork.approvedMedia?await embeddedPage([artwork],await mediaAdmission(req,res)):null;
      const origin = resolvePublicOrigin(req, settings?.publicBaseUrl);
      res.json({...toPublicArtwork(artwork,origin,page?.mediaMap.get(artwork.id)??null),...page?.info});
    } catch (err) {
      next(err);
    }
  },
);

export default publishingAdminRouter;
