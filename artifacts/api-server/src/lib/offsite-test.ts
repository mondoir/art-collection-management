import { createHash, randomBytes } from "node:crypto";
import { s3Request, withCredentials, S3Setup } from "./s3-request";
import { testS3Connection, uploadBackupToS3, type S3UploadConfig } from "./s3-upload";
import { dedicatedPrefix } from "./provider-retention";

export type OffsiteTest = { ok: true; objectKey: string } | { ok: false; step: "retention" | "write" | "read"; error: string };

/**
 * Retention rule, then a small object written and read back. The object stays:
 * the application never deletes remote data, and the retention rule expires it.
 */
export async function testOffsiteCopy(destination: S3UploadConfig): Promise<OffsiteTest> {
  let cfg: S3UploadConfig;
  try {
    cfg = await withCredentials(destination);
  } catch (error) {
    if (!(error instanceof S3Setup) && (error as { code?: string }).code !== "SECRET_UNREADABLE") throw error;
    return { ok: false, step: "write", error: (error as Error).message };
  }
  const retention = await testS3Connection(cfg);
  if (!retention.ok) return { ok: false, step: "retention", error: retention.error ?? "Retention check failed." };
  const body = randomBytes(1024);
  const sha256 = createHash("sha256").update(body).digest("hex");
  const name = `connection-test-${randomBytes(8).toString("hex")}.bin`;
  const written = await uploadBackupToS3(cfg, name, {
    size: body.length,
    sha256,
    read: () => (async function* () { yield body; })(),
  });
  if (!written.ok || !written.versionId) return { ok: false, step: "write", error: written.error ?? "The provider did not confirm the write." };
  const objectKey = dedicatedPrefix(cfg.prefix) + name;
  try {
    const res = await s3Request({ method: "GET", cfg, objectKey, query: { versionId: written.versionId } });
    const read = Buffer.from(await res.arrayBuffer());
    if (!res.ok || createHash("sha256").update(read).digest("hex") !== sha256)
      return { ok: false, step: "read", error: "The object could not be read back unchanged. Check the read permission." };
  } catch {
    return { ok: false, step: "read", error: "The object could not be read back." };
  }
  return { ok: true, objectKey };
}
