import { spawn } from "node:child_process";
import { once } from "node:events";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { BACKUP_DIR } from "./backup-paths";

export class UploadProblem extends Error {
  readonly code = "UPLOAD_CONFLICT";
  constructor(
    readonly statusCode: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}
export class UploadBusy extends UploadProblem {
  constructor() {
    super(409, "The upload is in use. Retry shortly.");
  }
}

/** Linux flock travels with the inherited open file description. The helper
 * exits immediately; Node retains the lock until close, even across renames
 * of the data. Never unlink this stable per-owner inode. A crash releases it.
 * No database connection is held on behalf of a slow sender. */
export async function exclusive<T>(
  owner: string,
  work: () => Promise<T>,
) {
  if (!/^[0-9a-f-]{36}$/.test(owner))
    throw new UploadProblem(400, "Invalid upload owner.");
  const lock = await open(
    path.join(BACKUP_DIR, `.transfer-lock-${owner}`),
    constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    const helper = spawn("flock", ["-n", "3"], {
      stdio: ["ignore", "ignore", "ignore", lock.fd],
    });
    const [code] = await once(helper, "exit");
    if (code === 1) throw new UploadBusy();
    if (code !== 0) throw Error("Upload locking unavailable.");
    return await work();
  } finally {
    await lock.close();
  }
}
