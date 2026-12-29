import {
  checkLifecycle,
  readLifecycle,
  dedicatedPrefix,
} from "./provider-retention";
import { matchesVersion, type VersionProof } from "./s3-proof";
import {
  base64Digest,
  s3Request,
  withCredentials,
  S3Setup,
  type S3Request,
  type S3UploadConfig,
  type UploadContent,
} from "./s3-request";
export type { S3UploadConfig, UploadContent } from "./s3-request";

export interface S3Result {
  ok: boolean;
  statusCode?: number;
  versionId?: string;
  objectKey?: string;
  error?: string;
}
/** A request as a result. Nothing the provider says is passed on. */
export async function attempt<T extends { ok: boolean }>(
  work: () => Promise<T | S3Result>,
): Promise<T | S3Result> {
  try {
    return await work();
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof S3Setup
          ? error.message
          : "Off-site provider unavailable or endpoint refused.",
    };
  }
}
function send(opts: S3Request): Promise<S3Result> {
  return attempt(async () => {
    const res = await s3Request(opts);
    await res.body?.cancel();
    if (!res.ok)
      return {
        ok: false,
        statusCode: res.status,
        error: `S3 responded with HTTP ${res.status}`,
      };
    return {
      ok: true,
      statusCode: res.status,
      versionId: res.headers.get("x-amz-version-id") ?? undefined,
      objectKey: opts.objectKey,
    };
  });
}
export const existing = (cfg: S3UploadConfig, objectKey: string) =>
  send({ method: "HEAD", cfg, objectKey });
/** Ask for the exact version, and compare what the provider holds. */
export function confirmVersion(
  cfg: S3UploadConfig,
  objectKey: string,
  proof: VersionProof,
): Promise<S3Result> {
  return attempt(async () => {
    if (!proof.versionId || proof.versionId === "null")
      return { ok: false, error: "Versioned storage required." };
    const res = await s3Request({
      method: "HEAD",
      cfg,
      objectKey,
      query: { versionId: proof.versionId },
      headers: { "x-amz-checksum-mode": "ENABLED" },
    });
    if (!res.ok)
      return {
        ok: false,
        statusCode: res.status,
        error: `S3 responded with HTTP ${res.status}`,
      };
    if (!matchesVersion(res.headers, proof))
      return { ok: false, error: "Off-site verification failed." };
    return { ok: true, statusCode: res.status, versionId: proof.versionId, objectKey };
  });
}
export const contentType = (filename: string) =>
  filename.endsWith(".tar")
    ? "application/x-tar"
    : filename.endsWith(".gz")
      ? "application/gzip"
      : "application/octet-stream";

export async function uploadBackupToS3(
  cfg: S3UploadConfig,
  filename: string,
  content: UploadContent,
): Promise<S3Result> {
  const bound = await attempt(async () => ({ ok: true as const, cfg: await withCredentials(cfg) }));
  if (!("cfg" in bound)) return bound;
  cfg = bound.cfg;
  const retention = await testS3Connection(cfg);
  if (!retention.ok) return retention;
  const objectKey = dedicatedPrefix(cfg.prefix) + filename;
  const checksum = base64Digest(content.sha256);
  let result = await send({
    method: "PUT",
    cfg,
    objectKey,
    body: content,
    headers: {
      "content-type": contentType(filename),
      "if-none-match": "*",
      "x-amz-checksum-sha256": checksum,
    },
  });
  // A previous PUT may have succeeded just before a disconnect. Never overwrite it.
  if (result.statusCode === 412) result = await existing(cfg, objectKey);
  if (!result.ok) return result;
  return confirmVersion(cfg, objectKey, {
    versionId: result.versionId ?? "",
    size: content.size,
    checksum,
  });
}

export async function testS3Connection(cfg: S3UploadConfig): Promise<S3Result> {
  try {
    dedicatedPrefix(cfg.prefix);
  } catch {
    return { ok: false, error: "A dedicated backup prefix is required." };
  }
  return attempt(async () => {
    const res = await s3Request({
      method: "GET",
      cfg,
      objectKey: "",
      query: { lifecycle: "" },
    });
    if (!res.ok) {
      await res.body?.cancel();
      return {
        ok: false,
        statusCode: res.status,
        error: `S3 responded with HTTP ${res.status}`,
      };
    }
    return checkLifecycle(await readLifecycle(res), cfg.prefix ?? "", cfg.retentionDays)
      ? { ok: true }
      : {
          ok: false,
          error:
            "No matching exclusive prefix lifecycle for current and noncurrent versions.",
        };
  });
}
