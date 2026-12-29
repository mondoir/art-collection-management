import { createHash } from "node:crypto";
import { and, eq, gt, sql, getTableColumns } from "drizzle-orm";
import {
  documentAssetsTable as docs,
  mediaAssetsTable as media,
} from "@workspace/db";
import type { Request } from "express";
import { visible } from "./document-policy";
import { metadata, derivative, readBounded } from "./media-derivatives";
import type { Tx } from "./publication-policy";
export const pdfLimit = 10 * 1024 * 1024;
const { dataBase64, ...documents } = getTableColumns(docs);
function entry(
  assetId: number,
  variant: "thumb" | "display" | "pdf",
  data: Buffer,
  expected?: string,
) {
  const sha256 = createHash("sha256").update(data).digest("hex");
  if (expected !== undefined && expected !== sha256)
    throw Error("Archive checksum mismatch");
  return {
    assetId,
    variant,
    bytes: data.length,
    sha256,
    dataBase64: data.toString("base64"),
  };
}
export async function* exportFiles(tx: Tx, req: Request, signal: AbortSignal) {
  let after = 0;
  while (true) {
    signal.throwIfAborted();
    const rows = await tx
      .select(metadata)
      .from(media)
      .where(gt(media.id, after))
      .orderBy(media.id)
      .limit(32);
    if (!rows.length) break;
    for (const row of rows) {
      yield entry(
        row.id,
        "display",
        await derivative(row, "display", signal),
        row.checksumSha256,
      );
      yield entry(
        row.id,
        "thumb",
        await derivative(row, "thumb", signal),
        row.thumbChecksumSha256 ?? undefined,
      );
      after = row.id;
    }
  }
  after = 0;
  while (true) {
    signal.throwIfAborted();
    const rows = await tx
      .select(documents)
      .from(docs)
      .where(and(visible(req), gt(docs.id, after)))
      .orderBy(docs.id)
      .limit(32);
    if (!rows.length) break;
    for (const row of rows) {
      signal.throwIfAborted();
      if (row.byteSize < 1 || row.byteSize > pdfLimit)
        throw Error("Invalid PDF size");
      let data: Buffer;
      if (row.storagePath)
        data = await readBounded(
          row.storagePath,
          row.byteSize,
          signal,
          "documents",
        );
      else {
        const [legacy] = await tx
          .select({ dataBase64 })
          .from(docs)
          .where(
            and(
              eq(docs.id, row.id),
              sql`octet_length(${dataBase64})=${4 * Math.ceil(row.byteSize / 3)}`,
            ),
          );
        if (!legacy) throw Error("Missing PDF");
        data = Buffer.from(legacy.dataBase64, "base64");
        if (data.toString("base64") !== legacy.dataBase64)
          throw Error("Invalid PDF encoding");
      }
      if (data.length !== row.byteSize) throw Error("Invalid PDF length");
      yield entry(row.id, "pdf", data, row.checksumSha256);
      after = row.id;
    }
  }
}
