import crypto from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { ArchiveSource } from "./archive-source";
import { dedicatedPrefix } from "./provider-retention";
import { base64Digest, s3Request, withCredentials, type S3UploadConfig, type UploadContent } from "./s3-request";
import {
  attempt,
  confirmVersion,
  contentType,
  existing,
  testS3Connection,
  type S3Result,
} from "./s3-upload";

/**
 * A copy in parts. Each part carries its own digest, which the provider checks
 * and keeps, so an interrupted copy continues with the parts that are missing.
 */
const MIB = 1024 * 1024;
const LEAST_PART = 16 * MIB;
/** The protocol allows 10,000. */
const MOST_PARTS = 9_000;
const TRIES = 3;
const WAIT_MS = 2_000;
const BASE_MS = 30_000;
/** Slow office connections count here: 128 KiB per second is enough. */
const BYTES_PER_MS = 128;
const COMPLETE_MS = 5 * 60_000;
const PAGE = 100;

export const partSize = (size: number) =>
  Math.max(LEAST_PART, Math.ceil(size / MOST_PARTS / MIB) * MIB);

export interface CopyState {
  /** Of an earlier, interrupted copy of the same file. */
  uploadId: string | null;
  /** Kept before the first part is sent. */
  remember(uploadId: string | null): Promise<void>;
  /** After every part. Throws when the copy must stop. */
  advanced(): Promise<void>;
}
interface Part {
  number: number;
  size: number;
  checksum: string;
  etag: string;
}
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (value: string) =>
  value.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (all, name: string) =>
    name[0] === "#"
      ? String.fromCodePoint(Number(name[1]?.toLowerCase() === "x" ? "0" + name.slice(1) : name.slice(1)))
      : (ENTITIES[name] ?? all),
  );
const element = (xml: string, name: string) => {
  const match = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
  return match ? decode(match[1]!) : undefined;
};
const escape = (value: string) =>
  value.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const failure = (status: number): S3Result => ({
  ok: false,
  statusCode: status,
  error: `S3 responded with HTTP ${status}`,
});

async function sentParts(cfg: S3UploadConfig, objectKey: string, uploadId: string) {
  const parts = new Map<number, Part>();
  let marker = "0";
  for (;;) {
    const res = await s3Request({
      method: "GET",
      cfg,
      objectKey,
      query: { uploadId, "max-parts": String(PAGE), "part-number-marker": marker },
    });
    const xml = await res.text();
    // Expired, removed or not readable with these credentials: start again.
    if (res.status >= 400 && res.status < 500) return null;
    if (!res.ok) throw Error("Provider unavailable");
    for (const [block] of xml.matchAll(/<Part>.*?<\/Part>/gs)) {
      const number = Number(element(block, "PartNumber"));
      parts.set(number, {
        number,
        size: Number(element(block, "Size")),
        checksum: element(block, "ChecksumSHA256") ?? "",
        etag: element(block, "ETag") ?? "",
      });
    }
    const next = element(xml, "NextPartNumberMarker");
    if (element(xml, "IsTruncated") !== "true") return parts;
    if (!next || Number(next) <= Number(marker)) throw Error("Unexpected part list");
    marker = next;
  }
}
async function begin(cfg: S3UploadConfig, objectKey: string) {
  const res = await s3Request({
    method: "POST",
    cfg,
    objectKey,
    query: { uploads: "" },
    headers: {
      "content-type": contentType(objectKey),
      "x-amz-checksum-algorithm": "SHA256",
    },
  });
  const uploadId = element(await res.text(), "UploadId");
  if (!res.ok || !uploadId) throw Error("Provider unavailable");
  return uploadId;
}
async function sendPart(
  cfg: S3UploadConfig,
  objectKey: string,
  uploadId: string,
  number: number,
  content: UploadContent,
): Promise<Part> {
  const checksum = base64Digest(content.sha256);
  for (let tried = 1; ; tried++) {
    try {
      const res = await s3Request({
        method: "PUT",
        cfg,
        objectKey,
        query: { partNumber: String(number), uploadId },
        headers: { "x-amz-checksum-sha256": checksum },
        body: content,
        allowance: BASE_MS + Math.ceil(content.size / BYTES_PER_MS),
      });
      await res.body?.cancel();
      const etag = res.headers.get("etag");
      if (res.ok && etag) return { number, size: content.size, checksum, etag };
      throw Error(`Part refused with HTTP ${res.status}`);
    } catch (error) {
      if (tried === TRIES) throw error;
      await delay(WAIT_MS * tried);
    }
  }
}
async function complete(
  cfg: S3UploadConfig,
  objectKey: string,
  uploadId: string,
  parts: Part[],
): Promise<S3Result> {
  const xml = Buffer.from(
    `<CompleteMultipartUpload xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${parts
      .map(
        (p) =>
          `<Part><PartNumber>${p.number}</PartNumber><ETag>${escape(p.etag)}</ETag><ChecksumSHA256>${p.checksum}</ChecksumSHA256></Part>`,
      )
      .join("")}</CompleteMultipartUpload>`,
  );
  const res = await s3Request({
    method: "POST",
    cfg,
    objectKey,
    query: { uploadId },
    headers: { "content-type": "application/xml" },
    body: {
      size: xml.length,
      sha256: crypto.createHash("sha256").update(xml).digest("hex"),
      async *read() {
        yield xml;
      },
    },
    allowance: COMPLETE_MS,
  });
  const reply = await res.text();
  // The status is sent before the provider has joined the parts.
  if (!res.ok || /<Error[\s>]/.test(reply)) return failure(res.ok ? 500 : res.status);
  return { ok: true, versionId: res.headers.get("x-amz-version-id") ?? undefined, objectKey };
}
async function digest(source: ArchiveSource, start: number, end: number, whole: crypto.Hash) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of source.read(start, end)) {
    hash.update(chunk);
    whole.update(chunk);
  }
  return hash.digest();
}

/**
 * Gives up an unfinished copy, so the provider drops its parts. No stored object
 * is touched. A key without this permission leaves it to the retention rule.
 */
export async function abandonUpload(cfg: S3UploadConfig, filename: string, uploadId: string): Promise<boolean> {
  try {
    const res = await s3Request({ method: "DELETE", cfg: await withCredentials(cfg), objectKey: dedicatedPrefix(cfg.prefix) + filename, query: { uploadId } });
    await res.body?.cancel();
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}
export function uploadInParts(
  cfg: S3UploadConfig,
  filename: string,
  content: UploadContent,
  state: CopyState,
): Promise<S3Result> {
  return attempt(async () => {
    // The same keys for every part, also when they are changed during the copy.
    cfg = await withCredentials(cfg);
    const retention = await testS3Connection(cfg);
    if (!retention.ok) return retention;
    const objectKey = dedicatedPrefix(cfg.prefix) + filename;
    const size = partSize(content.size);
    // An earlier copy may have finished just before a disconnect.
    const present = await existing(cfg, objectKey);
    // Without permission to list, a provider answers 403 for a missing object.
    if (!present.ok && ![403, 404].includes(present.statusCode ?? 0)) return present;
    let uploadId = present.ok ? null : state.uploadId;
    let sent = uploadId ? await sentParts(cfg, objectKey, uploadId) : null;
    if (!present.ok && (!uploadId || !sent)) {
      uploadId = await begin(cfg, objectKey);
      sent = new Map();
      await state.remember(uploadId);
    }
    const parts: Part[] = [];
    const digests: Buffer[] = [];
    const whole = crypto.createHash("sha256");
    for (let start = 0, number = 1; start < content.size; start += size, number++) {
      const end = Math.min(content.size, start + size);
      const raw = await digest(content, start, end, whole);
      digests.push(raw);
      if (present.ok) continue;
      const known = sent!.get(number);
      parts.push(
        known?.size === end - start && known.checksum === raw.toString("base64") && known.etag
          ? known
          : await sendPart(cfg, objectKey, uploadId!, number, {
              size: end - start,
              sha256: raw.toString("hex"),
              read: (from = 0, to = end - start) => content.read(start + from, start + to),
            }),
      );
      await state.advanced();
    }
    if (whole.digest("hex") !== content.sha256) throw Error("The local file changed");
    let result = present;
    if (!present.ok) {
      result = await complete(cfg, objectKey, uploadId!, parts);
      if (!result.ok) return result;
      if (!result.versionId) result = await existing(cfg, objectKey);
      if (!result.ok) return result;
    }
    return confirmVersion(cfg, objectKey, {
      versionId: result.versionId ?? "",
      size: content.size,
      checksum: `${crypto.createHash("sha256").update(Buffer.concat(digests)).digest("base64")}-${digests.length}`,
    });
  });
}
