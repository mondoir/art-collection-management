import type { BackupSettingsRow } from "@workspace/db";
import { MIN_MANUAL_PASSPHRASE, MIN_PASSPHRASE, recoveryKey } from "./recovery-key";

export class BackupPolicyError extends Error {
  readonly statusCode = 409;
  readonly code = "BACKUP_KEY_REQUIRED";
  constructor() {
    super(
      "Encryption is required. Set up the recovery key under Backups, or supply a recovery passphrase of at least twelve characters.",
    );
  }
}
export async function backupKeyConfigured() {
  return Boolean((await recoveryKey()).key);
}
export async function encryptionKey(
  policy: Pick<BackupSettingsRow, "encryptionEnabled" | "offsiteEnabled">,
  manual?: string,
) {
  let key = manual?.trim();
  if (key && key.length < MIN_MANUAL_PASSPHRASE) throw new BackupPolicyError();
  if (!key) {
    const stored = await recoveryKey();
    // A key that was set and can no longer be read must not turn into an unencrypted backup.
    if (stored.problem) throw new BackupPolicyError();
    key = stored.key;
  }
  if (
    (key || policy.encryptionEnabled || policy.offsiteEnabled) &&
    key.length < MIN_PASSPHRASE
  )
    throw new BackupPolicyError();
  return key;
}
