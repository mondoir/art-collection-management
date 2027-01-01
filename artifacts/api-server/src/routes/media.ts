import { inputIssue } from "../lib/input-issue";
import {mediaAdmission} from "../lib/media-admission";
import {metadata,derivative} from "../lib/media-derivatives";
import {inspectImage,decodePayload} from "../lib/image-bounds";
import {visible,checkUpload} from "../lib/document-policy";
import {invalidateReview} from "../lib/publication-policy";
import { publishFiles } from "../lib/file-publication";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import express, { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, mediaAssetsTable, documentAssetsTable, artworksTable } from "@workspace/db";
import { UploadMediaAssetBody, ListMediaAssetsQueryParams, UploadDocumentAssetBody } from "@workspace/api-zod";
import { requirePermission } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { createRateLimiter } from "../lib/rate-limit";
import { stripImageMetadata } from "../lib/image-metadata";
import { isViewer } from "../lib/viewer-scope";

const router: IRouter = Router();
const admitUpload:express.RequestHandler=async (req,res,next) => {
    try { (await mediaAdmission(req,res)).throwIfAborted(); next(); } catch(error) { next(error); }
  };
const largeJsonBody = express.json({ limit: "16mb" });

const ALLOWED_MIME = new Set(["image/webp", "image/jpeg", "image/png"]);
const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

const uploadLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 40,
  label: "media-upload",
});

function getStorageDir(sub: "media" | "documents"): string {
  const base = process.env["MONDOIR_CM_DATA_DIR"] || path.resolve(process.cwd(), "data");
  return path.join(base, sub);
}

function extForMime(mime: string): string {
  if (mime === "image/webp") return "webp";
  if (mime === "image/png") return "png";
  if (mime === "application/pdf") return "pdf";
  return "jpg";
}

function formatMediaRow(row: Omit<typeof mediaAssetsTable.$inferSelect,"displayDataBase64"|"thumbDataBase64">) {
  const ref = row.publicId || String(row.id);
  return {
    id: row.id,
    publicId: row.publicId,
    artworkId: row.artworkId,
    filename: row.filename,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    originalBytes: row.originalBytes,
    displayBytes: row.displayBytes,
    thumbBytes: row.thumbBytes,
    checksumSha256: row.checksumSha256,
    displayUrl: `/api/media/${ref}/display`,
    thumbUrl: `/api/media/${ref}/thumb`,
    uploadedByEmail: row.uploadedByEmail,
    createdAt: row.createdAt.toISOString(),
  };
}

const mainPicture = sql`EXISTS (SELECT 1 FROM artworks a WHERE a.deleted_at IS NULL
  AND a.image_url = '/api/media/' || ${mediaAssetsTable.publicId}::text || '/display')`;

router.get("/media", async (req, res, next) => {
  try {
    const parsed = ListMediaAssetsQueryParams.safeParse(req.query);
    const artworkId = parsed.success ? parsed.data.artworkId : undefined;

    // A Viewer sees the picture each work is shown by, and no other upload.
    const visible = isViewer(req) ? mainPicture : undefined;
    const rows = await db
      .select(metadata)
      .from(mediaAssetsTable)
      .where(and(artworkId ? eq(mediaAssetsTable.artworkId, artworkId) : undefined, visible))
      .orderBy(desc(mediaAssetsTable.createdAt))
      .limit(artworkId ? 1000 : 100);

    res.json(rows.map(formatMediaRow));
  } catch (err) {
    next(err);
  }
});

router.post(
  "/media/upload",
  requirePermission("canMutateCatalogue"),
  uploadLimiter,
  admitUpload,
  largeJsonBody,
  async (req, res, next) => {
    try {
      const parsed = UploadMediaAssetBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: inputIssue(parsed.error, "Invalid image upload payload."), code: "VALIDATION_ERROR" });
        return;
      }

      const data = parsed.data;
      if (!ALLOWED_MIME.has(data.mimeType)) {
        res.status(400).json({
          error: "Unsupported image format. Only WebP, JPEG, and PNG derivatives are permitted.",
          code: "UNSUPPORTED_MEDIA",
        });
        return;
      }

      const sentDisplay=decodePayload(data.displayDataBase64,'display');
      const sentThumb=decodePayload(data.thumbDataBase64,'thumb');
      inspectImage(sentDisplay,data.mimeType,'display',data);
      inspectImage(sentThumb,data.mimeType,'thumb');
      const displayBuf=stripImageMetadata(sentDisplay,data.mimeType);
      const thumbBuf=stripImageMetadata(sentThumb,data.mimeType);

      const checksumSha256 = crypto.createHash("sha256").update(displayBuf).digest("hex");
      const safeFilename = data.filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
      const publicId = crypto.randomUUID();
      const ext = extForMime(data.mimeType);

      const displayRel = `${publicId}-display.${ext}`;
      const thumbRel = `${publicId}-thumb.${ext}`;
      const displayUrl = `/api/media/${publicId}/display`;
      const created = await publishFiles(async stage => {
        await stage("media", displayRel, displayBuf);
        await stage("media", thumbRel, thumbBuf);
        return async (tx) => {
        const [row] = await tx
          .insert(mediaAssetsTable)
          .values({
            publicId,
            artworkId: data.artworkId ?? null,
            filename: safeFilename,
            mimeType: data.mimeType,
            width: data.width,
            height: data.height,
            originalBytes: data.originalBytes,
            displayBytes: displayBuf.length,
            thumbBytes: thumbBuf.length,
            checksumSha256,
            thumbChecksumSha256: crypto.createHash("sha256").update(thumbBuf).digest("hex"),
            displayPath: displayRel,
            thumbPath: thumbRel,
            displayDataBase64: "",
            thumbDataBase64: "",
            uploadedByEmail: req.operator?.user.email ?? null,
          })
          .returning();

        if (data.artworkId) {
          // First, so that one replacement is one event in the rights history.
          await invalidateReview(tx,[data.artworkId],req,"image_replaced");
          await tx
            .update(artworksTable)
            .set({ imageUrl: displayUrl,isPublished:false, updatedAt: new Date() })
            .where(eq(artworksTable.id, data.artworkId));
        }

        await recordAuditEvent({
          req,
          tx,
          procedure: "Digital Asset Management",
          action: "UPLOAD_MEDIA",
          entityType: "media",
          entityId: row!.id,
          summary: `Stored local image ${safeFilename} (${data.width}x${data.height}, SHA256:${checksumSha256.slice(0, 12)}).`,
          details: {
            artworkId: data.artworkId ?? null,
            publicId,
            originalBytes: data.originalBytes,
            displayBytes: displayBuf.length,
            thumbBytes: thumbBuf.length,
            mimeType: data.mimeType,
          },
        });

        return row!;
        };
      });
      res.status(201).json(formatMediaRow(created));
    } catch (err) {
      next(err);
    }
  },
);

router.get("/media/:id/:variant", async (req, res, next) => {
  try {
    const rawId = req.params["id"] || "";
    const variant = req.params["variant"];

    if (!rawId || (variant !== "display" && variant !== "thumb")) {
      res.status(400).json({ error: "Invalid media asset request." });
      return;
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);
    if (!isUuid) {
      res.status(404).json({ error: "Media asset not found." });
      return;
    }

    const [row] = await db
      .select(metadata)
      .from(mediaAssetsTable)
      .where(and(eq(mediaAssetsTable.publicId, rawId), isViewer(req) ? mainPicture : undefined))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: "Media asset not found." });
      return;
    }

    const etag = `"${row.checksumSha256.slice(0, 16)}-${variant}"`;
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }

    const buf=await derivative(row,variant,await mediaAdmission(req,res));
    res.setHeader("Content-Type", row.mimeType);
    res.setHeader("Content-Length", String(buf.length));
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

// --- PDF Document Vault (Valuation Appraisals & Condition Reports) ---

router.post(
  "/documents/upload",
  uploadLimiter,
  admitUpload,
  largeJsonBody,
  async (req, res, next) => {
    try {
      const parsed = UploadDocumentAssetBody.strict().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid PDF upload payload.", code: "VALIDATION_ERROR" });
        return;
      }

      const {documentType,artworkId}=parsed.data;
      await checkUpload(req,documentType,artworkId);
      const cleanB64 = parsed.data.dataBase64.replace(/^data:application\/pdf;base64,/, "");
      const buf = Buffer.from(cleanB64, "base64");

      if (buf.length === 0 || buf.length > MAX_PDF_BYTES) {
        res.status(400).json({ error: "PDF file must be under 10 MB.", code: "PAYLOAD_TOO_LARGE" });
        return;
      }

      if (buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
        res.status(400).json({
          error: "Only valid PDF documents (%PDF-) are accepted.",
          code: "INVALID_PDF_SIGNATURE",
        });
        return;
      }

      const checksumSha256 = crypto.createHash("sha256").update(buf).digest("hex");
      const safeName = parsed.data.filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 140);
      const finalName = safeName.toLowerCase().endsWith(".pdf") ? safeName : `${safeName}.pdf`;
      const publicId = crypto.randomUUID();

      const relPath = `${publicId}.pdf`;


      const created = await publishFiles(async stage => {
        await stage("documents", relPath, buf);
        return async (tx) => {
        const [row] = await tx
          .insert(documentAssetsTable)
          .values({
            publicId,
            documentType,artworkId,reviewed:true,
            filename: finalName,
            mimeType: "application/pdf",
            byteSize: buf.length,
            checksumSha256,
            storagePath: relPath,
            dataBase64: "",
            uploadedByEmail: req.operator?.user.email ?? null,
          })
          .returning();

        await recordAuditEvent({
          req,
          tx,
          procedure: "Digital Asset Management",
          action: "UPLOAD_PDF",
          entityType: "document",
          entityId: row!.id,
          summary: `Archived PDF document ${row!.filename} (${Math.round(buf.length / 1024)} KB, SHA256:${checksumSha256.slice(0, 12)}).`,
        });

        return row!;
        };
      });

      res.status(201).json({
        id: created.id,
        publicId,
        filename: created.filename,
        byteSize: created.byteSize,
        checksumSha256: created.checksumSha256,
        documentUrl: `/api/documents/${publicId}`,
        uploadedByEmail: created.uploadedByEmail,
        createdAt: created.createdAt.toISOString(),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get("/documents/:id", async (req, res, next) => {
  try {
    const rawId = req.params["id"] || "";
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);
    if (!isUuid) {
      res.status(404).json({ error: "Document not found." });
      return;
    }

    res.setHeader("Cache-Control","private, no-store");
    const [row]=await db.select({filename:documentAssetsTable.filename,storagePath:documentAssetsTable.storagePath,dataBase64:documentAssetsTable.dataBase64}).from(documentAssetsTable).where(and(eq(documentAssetsTable.publicId,rawId),visible(req))).limit(1);
    if(!row){res.status(403).json({error:'Document not available.',code:'FORBIDDEN'});return}
    let buf: Buffer;
    if (row.storagePath) {
      buf = await fs.readFile(path.join(getStorageDir("documents"), path.basename(row.storagePath)));
    } else {
      buf = Buffer.from(row.dataBase64, "base64");
    }

    const encodedFilename = encodeURIComponent(row.filename);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Length", String(buf.length));
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${row.filename.replace(/"/g, "")}"; filename*=UTF-8''${encodedFilename}`,
    );
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

export default router;
