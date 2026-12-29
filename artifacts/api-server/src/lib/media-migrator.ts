import { metadata, inline, readBounded } from "./media-derivatives";
import { inspectImage } from "./image-bounds";
import crypto from "node:crypto";
import { publishFiles } from "./file-publication";
import { eq, inArray, isNull, ne, or } from "drizzle-orm";
import {
  db,
  artworksTable,
  conditionReportsTable,
  valuationsTable,
  mediaAssetsTable,
  documentAssetsTable,
} from "@workspace/db";
import { logger } from "./logger";

const BATCH_SIZE = 20;
const kept = (kind: string, id: number) =>
  logger.warn(
    { kind, id },
    "Embedded copy differs from its file. Both kept: an administrator must compare them with the recorded checksum",
  );

function extForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

/**
 * Whether the embedded copy may go. Only when the file on disk holds the same
 * bytes: a copy that differs may be the last intact original.
 */
async function sameAsStored(
  folder: "media" | "documents",
  name: string,
  copy: Buffer,
) {
  const stored = await readBounded(
    name,
    copy.length,
    new AbortController().signal,
    folder,
  ).catch(() => null);
  return !!stored && stored.equals(copy);
}

/**
 * Automatically migrates any legacy base64/numeric-ID media and PDF rows to disk + UUID publicIds
 * in bounded batches (S6) and rewrites legacy numeric artwork/document URLs on startup (S2).
 */
export async function migrateLegacyMediaAndDocsOnStartup(
  rewriteExisting = false,
): Promise<void> {
  const pendingMediaIds = (
    await db
      .select({ id: mediaAssetsTable.id })
      .from(mediaAssetsTable)
      .where(
        or(
          isNull(mediaAssetsTable.publicId),
          ne(mediaAssetsTable.displayDataBase64, ""),
          ne(mediaAssetsTable.thumbDataBase64, ""),
        ),
      )
  ).map((r) => r.id);

  const pendingDocIds = (
    await db
      .select({ id: documentAssetsTable.id })
      .from(documentAssetsTable)
      .where(
        or(
          isNull(documentAssetsTable.publicId),
          ne(documentAssetsTable.dataBase64, ""),
        ),
      )
  ).map((r) => r.id);

  if (
    !rewriteExisting &&
    pendingMediaIds.length === 0 &&
    pendingDocIds.length === 0
  ) {
    return;
  }

  let migratedMedia = 0;
  for (let i = 0; i < pendingMediaIds.length; i += BATCH_SIZE) {
    const batchIds = pendingMediaIds.slice(i, i + BATCH_SIZE);
    const rows = await db
      .select({
        ...metadata,
        hasDisplay: ne(mediaAssetsTable.displayDataBase64, ""),
        hasThumb: ne(mediaAssetsTable.thumbDataBase64, ""),
      })
      .from(mediaAssetsTable)
      .where(inArray(mediaAssetsTable.id, batchIds));

    for (const row of rows) {
      const publicId = row.publicId || crypto.randomUUID();
      const ext = extForMime(row.mimeType);
      let displayPath = row.displayPath;
      let thumbPath = row.thumbPath;
      let settled = true;
      for (const part of ["display", "thumb"] as const) {
        const file = part === "display" ? displayPath : thumbPath;
        if (!file || !(part === "display" ? row.hasDisplay : row.hasThumb)) continue;
        const copy = await inline(row.id, part, row[`${part}Bytes`]).catch(() => null);
        settled &&= !!copy && (await sameAsStored("media", file, copy));
      }
      if (!settled) {
        kept("image", row.id);
        continue;
      }

      await publishFiles(async (stage) => {
        if (!displayPath && row.hasDisplay) {
          const data = await inline(row.id, "display", row.displayBytes);
          inspectImage(data, row.mimeType, "display", row);
          displayPath = `${crypto.randomUUID()}-display.${ext}`;
          await stage("media", displayPath, data);
        }
        if (!thumbPath && row.hasThumb) {
          const data = await inline(row.id, "thumb", row.thumbBytes);
          inspectImage(data, row.mimeType, "thumb");
          thumbPath = `${crypto.randomUUID()}-thumb.${ext}`;
          await stage("media", thumbPath, data);
        }
        return async (tx) => {
          await tx
            .update(mediaAssetsTable)
            .set({
              publicId,
              displayPath,
              thumbPath,
              displayDataBase64: "",
              thumbDataBase64: "",
            })
            .where(eq(mediaAssetsTable.id, row.id));
        };
      });
      migratedMedia += 1;
    }

    logger.info(
      { migratedMedia, totalPendingMedia: pendingMediaIds.length },
      "Media disk migration batch progress",
    );
  }

  let migratedDocs = 0;
  for (let i = 0; i < pendingDocIds.length; i += BATCH_SIZE) {
    const batchIds = pendingDocIds.slice(i, i + BATCH_SIZE);
    const rows = await db
      .select()
      .from(documentAssetsTable)
      .where(inArray(documentAssetsTable.id, batchIds));

    for (const row of rows) {
      const publicId = row.publicId || crypto.randomUUID();
      let storagePath = row.storagePath;
      if (
        storagePath &&
        row.dataBase64 &&
        !(await sameAsStored("documents", storagePath, Buffer.from(row.dataBase64, "base64")))
      ) {
        kept("document", row.id);
        continue;
      }
      await publishFiles(async (stage) => {
        if (!storagePath && row.dataBase64) {
          storagePath = `${crypto.randomUUID()}.pdf`;
          await stage(
            "documents",
            storagePath,
            Buffer.from(row.dataBase64, "base64"),
          );
        }
        return async (tx) => {
          await tx
            .update(documentAssetsTable)
            .set({ publicId, storagePath, dataBase64: "" })
            .where(eq(documentAssetsTable.id, row.id));
        };
      });
      migratedDocs += 1;
    }

    logger.info(
      { migratedDocs, totalPendingDocs: pendingDocIds.length },
      "Document disk migration batch progress",
    );
  }

  // Rewrite legacy numeric /api/media/<id>/display and /api/documents/<id> links
  const mediaIdToPublic = new Map<number, string>();
  for (const r of await db
    .select({ id: mediaAssetsTable.id, publicId: mediaAssetsTable.publicId })
    .from(mediaAssetsTable)) {
    if (r.publicId) mediaIdToPublic.set(r.id, r.publicId);
  }
  const docIdToPublic = new Map<number, string>();
  for (const r of await db
    .select({
      id: documentAssetsTable.id,
      publicId: documentAssetsTable.publicId,
    })
    .from(documentAssetsTable)) {
    if (r.publicId) docIdToPublic.set(r.id, r.publicId);
  }

  for (const art of await db
    .select({ id: artworksTable.id, imageUrl: artworksTable.imageUrl })
    .from(artworksTable)) {
    const m = art.imageUrl?.match(/^\/api\/media\/(\d+)\/(display|thumb)$/);
    if (m) {
      const pub = mediaIdToPublic.get(Number(m[1]));
      if (pub) {
        await db
          .update(artworksTable)
          .set({ imageUrl: `/api/media/${pub}/${m[2]}` })
          .where(eq(artworksTable.id, art.id));
      }
    }
  }
  for (const val of await db
    .select({
      id: valuationsTable.id,
      documentUrl: valuationsTable.documentUrl,
    })
    .from(valuationsTable)) {
    const m = val.documentUrl?.match(/^\/api\/documents\/(\d+)$/);
    if (m) {
      const pub = docIdToPublic.get(Number(m[1]));
      if (pub) {
        await db
          .update(valuationsTable)
          .set({ documentUrl: `/api/documents/${pub}` })
          .where(eq(valuationsTable.id, val.id));
      }
    }
  }
  for (const cr of await db
    .select({
      id: conditionReportsTable.id,
      documentUrl: conditionReportsTable.documentUrl,
    })
    .from(conditionReportsTable)) {
    const m = cr.documentUrl?.match(/^\/api\/documents\/(\d+)$/);
    if (m) {
      const pub = docIdToPublic.get(Number(m[1]));
      if (pub) {
        await db
          .update(conditionReportsTable)
          .set({ documentUrl: `/api/documents/${pub}` })
          .where(eq(conditionReportsTable.id, cr.id));
      }
    }
  }

  logger.info(
    { migratedMedia, migratedDocs },
    "Completed batched legacy media/document migration and UUID URL rewrite",
  );
}
