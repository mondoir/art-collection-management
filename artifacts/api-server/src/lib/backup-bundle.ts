import crypto from "node:crypto";
import path from "node:path";
import type { ArchiveContents } from "./archive-container";
import type { BackupArchivePayload } from "./backup-codec";

type Files = BackupArchivePayload["files"];
type Kind = "media" | "documents";
type Row = Record<string, unknown>;
export interface Measured {
  size: number;
  hash: string;
}
/** One stored original and what its record says about it. */
export interface FileRef {
  kind: Kind;
  part: "image" | "thumbnail" | "document";
  relative: unknown;
  inline: unknown;
  size: unknown;
  /** Absent when only the length was recorded. */
  checksum: unknown;
}
export const mediaRefs = (row: Row): FileRef[] => [
  {
    kind: "media",
    part: "image",
    relative: row.displayPath,
    inline: row.displayDataBase64,
    size: row.displayBytes,
    checksum: row.checksumSha256,
  },
  {
    kind: "media",
    part: "thumbnail",
    relative: row.thumbPath,
    inline: row.thumbDataBase64,
    size: row.thumbBytes,
    checksum: row.thumbChecksumSha256 ?? undefined,
  },
];
export const documentRefs = (row: Row): FileRef[] => [
  {
    kind: "documents",
    part: "document",
    relative: row.storagePath,
    inline: row.dataBase64,
    size: row.byteSize,
    checksum: row.checksumSha256,
  },
];
function decode(value: unknown): Measured {
  if (typeof value !== "string" || !value)
    throw new Error("Missing file data.");
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value)
    throw new Error("Invalid file encoding.");
  return {
    size: bytes.length,
    hash: crypto.createHash("sha256").update(bytes).digest("hex"),
  };
}
export function bundledName({ relative }: FileRef) {
  if (relative != null && (typeof relative !== "string" || !relative.trim()))
    throw new Error("Invalid file reference.");
  return relative ? path.basename(String(relative)) : null;
}
/**
 * The bytes agree with their record. The writer and the restore both ask this,
 * so a backup cannot be made that the restore would refuse. Returns the key of
 * the bundled file, or null when the bytes are embedded in the row.
 */
export function checkRef(
  ref: FileRef,
  stored: ((key: string, name: string) => Measured) | null,
) {
  const name = bundledName(ref);
  const key = stored && name ? `${ref.kind}/${name}` : null;
  const bytes = key ? stored!(key, name!) : decode(ref.inline);
  if (
    bytes.size !== ref.size ||
    (ref.checksum !== undefined && bytes.hash !== ref.checksum)
  )
    throw new Error(`Invalid ${ref.kind} size or SHA-256 checksum.`);
  if (key && ref.inline && decode(ref.inline).hash !== bytes.hash)
    throw new Error("Conflicting embedded file.");
  return key && { key, hash: bytes.hash };
}
// The generation prefix must fit on disk even on the first restore.
const MAX_COMPONENT_BYTES = 255;
const GENERATION_BYTES = 'gen-000000000000-'.length;
export function restoreBasename(name: string) {
  const base = name.replace(/^gen-[a-f0-9]{12}-/, '');
  if (!base.trim() || /[\\/\0]/.test(base) || base === '.' || base === '..' ||
      Buffer.byteLength(base) + GENERATION_BYTES > MAX_COMPONENT_BYTES)
    throw new Error('Invalid or unreferenced bundled file.');
  return base;
}
/** Restored files lose the prefix of the restore that wrote them. */
export function checkNames(kind: Kind, names: Iterable<string>) {
  const targets = new Set<string>();
  for (const name of names) {
    const base = restoreBasename(name);
    if (targets.has(base))
      throw new Error(`Duplicate ${kind} target basename.`);
    targets.add(base);
  }
}

export function checkBundle(
  files: Files,
  data: BackupArchivePayload["data"],
  contents?: ArchiveContents,
) {
  const refs = { media: 0, documents: 0 };
  let legacyInlineFallbackCount = 0;
  const referenced = new Set<string>();
  if (
    files !== undefined &&
    (!files ||
      (contents
        ? [files.manifest]
        : [files.media, files.documents, files.manifest]
      ).some((map) => !map || typeof map !== "object" || Array.isArray(map)))
  )
    throw new Error("Invalid file manifest.");
  if (contents && (!files || files.media || files.documents))
    throw new Error("Invalid file manifest.");
  const names = (kind: Kind) =>
    contents
      ? [...contents.files.values()].filter((f) => f.kind === kind).map((f) => f.name)
      : Object.keys(files?.[kind] ?? {});
  const stored = (key: string, kind: Kind, name: string) => {
    if (!contents) return decode(files![kind]![name]);
    const file = contents.files.get(key);
    if (!file?.size) throw new Error("Missing file data.");
    return file;
  };
  function verify(ref: FileRef) {
    const bundled = checkRef(
      ref,
      files ? (key, name) => stored(key, ref.kind, name) : null,
    );
    if (!bundled) {
      legacyInlineFallbackCount++;
      return;
    }
    if (files?.manifest?.[bundled.key] !== bundled.hash)
      throw new Error(
        `Missing or mismatched ${ref.kind} SHA-256 manifest entry.`,
      );
    referenced.add(bundled.key);
    refs[ref.kind]++;
  }
  for (const row of data.mediaAssets) mediaRefs(row).forEach(verify);
  for (const row of data.documentAssets) documentRefs(row).forEach(verify);
  for (const kind of ["media", "documents"] as const) {
    const bundled = names(kind);
    if (bundled.some((name) => !referenced.has(`${kind}/${name}`)))
      throw new Error("Invalid or unreferenced bundled file.");
    checkNames(kind, bundled);
  }
  if (Object.keys(files?.manifest ?? {}).length !== referenced.size)
    throw new Error("Unmatched file manifest entries.");
  return {
    requiredMediaCount: refs.media,
    requiredDocCount: refs.documents,
    legacyInlineFallbackCount,
  };
}
