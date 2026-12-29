import crypto from "node:crypto";
import type { ArchiveSource } from "./archive-source";
import { outbound } from "./pinned-https";
import { resolveStorageKeys, type StorageKeys } from "./integration-store";

export interface S3UploadConfig {
  provider: string;
  endpoint?: string | null;
  bucket: string;
  region: string;
  prefix?: string | null;
  retentionDays: number;
  credentials?: StorageKeys;
}
/** Streamed content. The digest is known before the request is signed. */
export interface UploadContent extends ArchiveSource {
  sha256: string;
}
/** Refused before anything was sent. The text is safe to show. */
export class S3Setup extends Error {}
const REQUEST_MS = 30_000;
const UPLOAD_BYTES_PER_MS = 1024;
const DEFAULT_REGION = "us-east-1";

const hmac = (key: Buffer | string, data: string) =>
  crypto.createHmac("sha256", key).update(data, "utf8").digest();
const sha256Hex = (data: Buffer | string) =>
  crypto.createHash("sha256").update(data).digest("hex");
export const base64Digest = (hex: string) => Buffer.from(hex, "hex").toString("base64");

/** The keys in force for this destination. Read once for a whole operation. */
export async function withCredentials<T extends S3UploadConfig>(cfg: T): Promise<T & { credentials: StorageKeys }> {
  return { ...cfg, credentials: cfg.credentials ?? (await storageKeys(cfg)) };
}
async function storageKeys(cfg: S3UploadConfig): Promise<StorageKeys> {
  const found = await resolveStorageKeys(cfg.endpoint);
  if (!found.keys) throw new S3Setup(found.problem ?? "Off-site storage keys are not entered.");
  return found.keys;
}
function objectUrl(cfg: S3UploadConfig, objectKey: string) {
  let url: URL;
  try {
    const key = objectKey.replace(/^\/+/, "");
    const base = cfg.endpoint?.trim().replace(/\/+$/, "");
    url = new URL(
      base
        ? `${base}/${cfg.bucket}/${key}`
        : `https://${cfg.bucket}.s3.${cfg.region || DEFAULT_REGION}.amazonaws.com/${key}`,
    );
  } catch {
    throw new S3Setup("Invalid off-site endpoint.");
  }
  if (url.search || url.hash || !decodeURIComponent(url.pathname).endsWith(`/${objectKey}`))
    throw new S3Setup("Invalid off-site object path.");
  return url;
}
const encode = (value: string) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );

export interface S3Request {
  method: "PUT" | "HEAD" | "GET" | "POST" | "DELETE";
  cfg: S3UploadConfig;
  objectKey: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: UploadContent;
  /** Milliseconds. By default at least 1 MiB per second for an upload. */
  allowance?: number;
}
/** One request signed with AWS Signature Version 4, over a pinned connection. */
export async function s3Request(opts: S3Request) {
  const { cfg, method, body } = opts;
  const creds = cfg.credentials ?? (await storageKeys(cfg));
  if (!cfg.bucket?.trim()) throw new S3Setup("Off-site bucket name is required.");
  const region = cfg.region?.trim() || DEFAULT_REGION;
  const url = objectUrl(cfg, opts.objectKey);
  const canonicalUri = url.pathname;
  url.search = Object.entries(opts.query ?? {})
    .map(([key, value]) => `${encode(key)}=${encode(value)}`)
    .sort()
    .join("&");
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = body?.sha256 ?? sha256Hex("");
  const headers: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    ...opts.headers,
  };
  const names = Object.keys(headers).sort();
  const signedHeaders = names.join(";");
  const canonicalRequest = [
    method,
    canonicalUri,
    url.search.slice(1),
    names.map((k) => `${k}:${headers[k]}\n`).join(""),
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const key = [dateStamp, region, "s3", "aws4_request"].reduce<Buffer | string>(
    hmac,
    `AWS4${creds.secretAccessKey}`,
  );
  const signature = crypto
    .createHmac("sha256", key)
    .update(["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n"), "utf8")
    .digest("hex");
  const controller = new AbortController();
  const allowance =
    opts.allowance ?? REQUEST_MS + Math.ceil((body?.size ?? 0) / UPLOAD_BYTES_PER_MS);
  const timer = setTimeout(() => controller.abort(), allowance);
  try {
    return await outbound.backup(url.toString(), {
      method,
      headers: {
        ...headers,
        Authorization: `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      },
      ...(body && { body: body.read(), size: body.size, allowance }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}
