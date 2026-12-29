import { recoveryKey } from "./recovery-key";
import { createHash } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { fromBuffer, fromFile, openArchive, spool, type ArchiveSource } from "./archive-source";
import type { OpenArchive } from "./archive-container";
import { archiveMemory, ExternalRecoveryRequired } from "./backup-capacity";
import { parseUploadedBackup } from "./backup-codec";
import { uploadOwner } from "./upload-owner";
import { withUpload } from "./backup-uploads";
import { reportProgress } from "./long-reply";

const MIN_ARCHIVE = 10;
export class NoArchive extends Error {}
const text = (value: unknown) =>
  typeof value === "string" ? value : undefined;

/**
 * The archive of a request, from any of three transports: a finished upload in
 * parts, one binary body, or the older JSON text. It stays open for `use`,
 * because the images and PDFs are read from it while they are restored.
 */
export async function withArchive<T>(
  req: Request,
  res: Response,
  use: (opened: OpenArchive, digest: () => Promise<string>) => Promise<T>,
) {
  // The same SHA-256 the server records for its own backups.
  const digestOf = (source: ArchiveSource) => async () => {
    const hash = createHash("sha256");
    for await (const chunk of source.read()) hash.update(chunk);
    return hash.digest("hex");
  };
  const body = (req.body ?? {}) as Record<string, unknown>;
  const binary = req.is("application/octet-stream");
  if (!binary && typeof body["uploadId"] !== "string") {
    const data = body["dataBase64"];
    if (typeof data !== "string" || data.length < MIN_ARCHIVE)
      throw new NoArchive("Please attach a backup archive file.");
    return use(await parseUploadedBackup(data, text(body["passphrase"])), digestOf(fromBuffer(Buffer.from(data, "base64"))));
  }
  const read = async (
    file: import("node:fs/promises").FileHandle,
    size: number,
  ) => {
    if (size < MIN_ARCHIVE)
      throw new NoArchive("Please attach a backup archive file.");
    const key = binary
      ? req.headers["x-backup-passphrase"]
      : body["passphrase"];
    const source = fromFile(file, size);
    // Left blank, the server's recovery key is used, as the screen says.
    const typed = text(key);
    const passphrase = typed ?? ((await recoveryKey()).key || undefined);
    const opened = await openArchive(source, passphrase, (done) =>
      reportProgress(res, done, size),
    ).catch((error: unknown) => {
      if (typed || !passphrase || !/Decryption failed/.test((error as Error).message)) throw error;
      throw new Error("This server's recovery key does not open this backup. Enter the passphrase it was made with.");
    });
    return await use(opened, digestOf(source));
  };
  if (!binary)
    return withUpload(uploadOwner(req), String(body["uploadId"]), read);
  const { file, size } = await receive(req);
  try {
    return await read(file, size);
  } finally {
    await file.close();
  }
}
async function receive(req: Request) {
  const encoding = req.headers["content-encoding"];
  if (encoding && encoding !== "identity")
    throw Object.assign(Error("Content encoding is not supported."), {
      statusCode: 415,
      code: "UNSUPPORTED_ENCODING",
    });
  const { file, source } = await spool(
    req,
    Number(req.headers["content-length"] ?? 0),
  );
  return { file, size: source.size };
}
// The older JSON transport holds the text, its decoded bytes and the archive.
const JSON_COPIES = 3;
export const jsonAdmission: RequestHandler = (req, res, next) => {
  const size = Number(req.headers["content-length"] ?? 0);
  if (req.is("application/json") && size * JSON_COPIES > archiveMemory())
    refused(
      new ExternalRecoveryRequired(
        "This backup is too large for the JSON transport. Send the file itself, or upload it in parts.",
      ),
      res,
    );
  else next();
};
/** Answer a known refusal with its own status and code. */
export function refused(error: unknown, res: Response) {
  const known = error as { statusCode?: number; code?: string } | null;
  if (!(error instanceof Error) || !known?.statusCode || !known.code)
    return false;
  if (![404, 409, 415, 429].includes(known.statusCode)) return false;
  if (known.code === "REGISTER_CONFLICT") return false;
  if (known.statusCode === 429) res.setHeader("Retry-After", "5");
  res.status(known.statusCode).json({ error: error.message, code: known.code });
  return true;
}
