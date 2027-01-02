import { deriveKey } from "./derive-key";
import crypto from "node:crypto";
import { TAG } from "./archive-cipher";
import { fromBuffer, HEADER, openArchive } from "./archive-source";
import type { OpenArchive } from "./archive-container";
/** The envelope of archives up to version 1.0.78. AES-256-GCM client-side encryption using scrypt-derived 32-byte key. */
export async function encryptPayload(
  plainBuf: Buffer,
  passphrase: string,
): Promise<Buffer> {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = await deriveKey(passphrase, salt, 32);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([
    Buffer.from("ATHARENC1", "utf8"),
    salt,
    iv,
    tag,
    encrypted,
  ]);
}

export async function decryptPayload(
  encBuf: Buffer,
  passphrase: string,
): Promise<Buffer> {
  if (encBuf.subarray(0, 9).toString("utf8") !== "ATHARENC1") {
    throw new Error(
      "File is not a valid AES-256-GCM Mondoir encrypted archive.",
    );
  }
  if (encBuf.length < HEADER) throw Error("Archive truncated.");
  const salt = encBuf.subarray(9, 25);
  const iv = encBuf.subarray(25, 37);
  const tag = encBuf.subarray(37, HEADER);
  const ciphertext = encBuf.subarray(HEADER);
  const key = await deriveKey(passphrase, salt, 32);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, {
    authTagLength: TAG,
  });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export interface BackupArchivePayload {
  /** v1 carries its files as text in `files`. v2 keeps them beside the records. */
  format: "athar-backup-v1" | "athar-backup-v2";
  /** Schema manifest revision: see MANIFEST_VERSION in backup-manifest. */
  manifestVersion?: number;
  createdAt: string;
  appVersion: string;
  installationId: string;
  recovery?: { policy: "destination-accounts-v1"; scheduleHourUtc: number };
  receipts?: import("./receipt-archive").ReceiptArchive;
  register?: import("./register-archive").RegisterArchive;
  rights?: import("./portable-history").RightsArchive;
  counts: Record<string, number>;
  files?: {
    media?: Record<string, string>;
    documents?: Record<string, string>;
    /** R06: SHA-256 checksums for every bundled media and document file */
    manifest?: Record<string, string>;
  };
  data: {
    licenses?: Record<string, unknown>[];
    orgSettings: Record<string, unknown>[];
    orgUsers: Record<string, unknown>[];
    counterparties?: Record<string, unknown>[];
    authorities?: Record<string, unknown>[];
    artworkAuthorities?: Record<string, unknown>[];
    artworkRelations?: Record<string, unknown>[];
    exhibitions?: Record<string, unknown>[];
    exhibitionVenues?: Record<string, unknown>[];
    exhibitionObjects?: Record<string, unknown>[];
    exhibitionRecords?: Record<string, unknown>[];
    artworkDescriptions?: Record<string, unknown>[];
    provenanceEntries?: Record<string, unknown>[];
    shipments?: Record<string, unknown>[];
    insuranceClaims?: Record<string, unknown>[];
    insuranceClaimObjects?: Record<string, unknown>[];
    locations: Record<string, unknown>[];
    artworks: Record<string, unknown>[];
    movements: Record<string, unknown>[];
    entryExits: Record<string, unknown>[];
    conditionReports: Record<string, unknown>[];
    loans: Record<string, unknown>[];
    valuations: Record<string, unknown>[];
    mediaAssets: Record<string, unknown>[];
    documentAssets: Record<string, unknown>[];
    auditLogs: Record<string, unknown>[];
    acquisitions?: Record<string, unknown>[];
    locationAudits?: Record<string, unknown>[];
    documentationPlans?: Record<string, unknown>[];
    incidents?: Record<string, unknown>[];
    checklistProgress?: Record<string, unknown>[];
    loanObjects?: Record<string, unknown>[];
    entryExitObjects?: Record<string, unknown>[];
    collectionUses?: Record<string, unknown>[];
    collectionReviews?: Record<string, unknown>[];
    conservationTreatments?: Record<string, unknown>[];
    insurancePolicies?: Record<string, unknown>[];
    emergencyPlans?: Record<string, unknown>[];
    reproductionRecords?: Record<string, unknown>[];
    migrationBatches?: Record<string, unknown>[];
  };
}

export async function parseBackupBuffer(
  raw: Buffer,
  passphrase?: string,
): Promise<BackupArchivePayload> {
  return (await openArchive(fromBuffer(raw), passphrase)).archive;
}

export async function parseUploadedBackup(
  base64Input: string,
  passphrase?: string,
): Promise<OpenArchive> {
  const cleanB64 = base64Input.includes(",")
    ? base64Input.split(",")[1]!
    : base64Input;
  const raw = Buffer.from(cleanB64, "base64");
  if (raw.toString("base64") !== cleanB64)
    throw Error("Invalid backup encoding.");
  return openArchive(fromBuffer(raw), passphrase);
}
