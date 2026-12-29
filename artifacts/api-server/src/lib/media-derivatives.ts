import { db, mediaAssetsTable as m } from "@workspace/db";
import { and, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { open } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import {
  limits,
  decodePayload,
  InvalidDerivative,
  inspectImage,
  type Variant,
} from "./image-bounds";
const { displayDataBase64, thumbDataBase64, ...metadata } = getTableColumns(m);
export { metadata };
type Row = Omit<typeof m.$inferSelect, "displayDataBase64" | "thumbDataBase64">;
export const inlineBudget = 16 * 1024 * 1024;
export async function inline(id: number, variant: Variant, expected: number) {
  const column = variant === "display" ? displayDataBase64 : thumbDataBase64;
  if (expected < 1 || expected > limits[variant].bytes)
    throw new InvalidDerivative();
  const [row] = await db
    .select({ text: column })
    .from(m)
    .where(
      and(
        eq(m.id, id),
        sql`octet_length(${column})=${4 * Math.ceil(expected / 3)}`,
      ),
    );
  if (!row) throw new InvalidDerivative();
  return decodePayload(row.text, variant);
}
export async function readBounded(
  rel: string,
  expected: number,
  signal: AbortSignal,
  folder: "media" | "documents" = "media",
) {
  const base =
    process.env["MONDOIR_CM_DATA_DIR"] || path.resolve(process.cwd(), "data");
  if (rel !== path.basename(rel)) throw new InvalidDerivative();
  const file = await open(
    path.join(base, folder, rel),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size !== expected) throw new InvalidDerivative();
    signal.throwIfAborted();
    const data = Buffer.allocUnsafe(expected);
    let position = 0;
    while (position < expected) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(
        data,
        position,
        Math.min(65536, expected - position),
        position,
      );
      if (!bytesRead) throw new InvalidDerivative();
      position += bytesRead;
    }
    if ((await file.stat()).size !== expected) throw new InvalidDerivative();
    return data;
  } finally {
    await file.close();
  }
}
export async function derivative(
  row: Row,
  variant: Variant,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const expected = row[`${variant}Bytes`];
  const rel = row[`${variant}Path`];
  if (expected <= 0 || expected > limits[variant].bytes)
    throw new InvalidDerivative();
  const data = rel
    ? await readBounded(rel, expected, signal)
    : await inline(row.id, variant, expected);
  signal.throwIfAborted();
  if (data.length !== expected) throw new InvalidDerivative();
  inspectImage(
    data,
    row.mimeType,
    variant,
    variant === "display" ? row : undefined,
  );
  return data;
}
export type Embedded = {
  mimeType: string;
  displayDataBase64: string;
  thumbDataBase64: string;
};
export async function embeddedPage(
  works: readonly { id: number; approvedMedia: number | null }[],
  signal: AbortSignal,
) {
  const ids = works.flatMap((w) => (w.approvedMedia ? [w.approvedMedia] : []));
  const records = ids.length
    ? await db.select(metadata).from(m).where(inArray(m.id, ids))
    : [];
  const mediaMap = new Map<number, Embedded>();
  const omitted: { artworkId: number; reason: "budget" | "unavailable" }[] = [];
  let mediaBytesUsed = 0;
  let remaining = inlineBudget;
  for (const { id, approvedMedia } of works) {
    signal.throwIfAborted();
    if (!approvedMedia) continue;
    const row = records.find(
      (m) => m.id === approvedMedia && m.artworkId === id,
    );
    if (
      !row ||
      row.displayBytes < 1 ||
      row.thumbBytes < 1 ||
      row.displayBytes > limits.display.bytes ||
      row.thumbBytes > limits.thumb.bytes
    ) {
      omitted.push({ artworkId: id, reason: "unavailable" });
      continue;
    }
    if (row.displayBytes + row.thumbBytes > remaining) {
      omitted.push({ artworkId: id, reason: "budget" });
      continue;
    }
    // Failed pairs also consume read capacity, but never count as delivered bytes.
    remaining -= row.displayBytes + row.thumbBytes;
    try {
      const display = await derivative(row, "display", signal);
      const thumb = await derivative(row, "thumb", signal);
      mediaBytesUsed += display.length + thumb.length;
      mediaMap.set(id, {
        mimeType: row.mimeType,
        displayDataBase64: display.toString("base64"),
        thumbDataBase64: thumb.toString("base64"),
      });
    } catch (error) {
      signal.throwIfAborted();
      if (
        !(error instanceof InvalidDerivative) &&
        !(error instanceof Error && "code" in error && error.code === "ENOENT")
      )
        throw error;
      omitted.push({ artworkId: id, reason: "unavailable" });
    }
  }
  return {
    mediaMap,
    info: { mediaBytesUsed, mediaTruncated: omitted.length > 0, omitted },
  };
}
