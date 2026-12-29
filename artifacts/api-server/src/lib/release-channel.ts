// The one owner of the saved update check: asking the official channel and
// recording the answer happen together, one question at a time. Nothing is kept
// in the process, so a restart or a second process sees the same state.
import { eq, sql } from "drizzle-orm";
import { db, backupSettingsTable } from "@workspace/db";
import { getOrCreateBackupSettings } from "./backup-engine";
import { discoverRelease, ReleaseCheckError, type Release } from "./release-discovery";
import { recordCheck, withdrawn, WITHDRAWN } from "./release-status";
import { APP_VERSION } from "./version";

const CHECK_LOCK = 8842406;
export type ChannelAnswer = { release: Release | null; failure: null } | { release: null; failure: ReleaseCheckError };

let queue: Promise<unknown> = Promise.resolve();

/** Asks GitHub now and records what happened, including a failure. */
export function askReleaseChannel(): Promise<ChannelAnswer> {
  const answer = queue.then(observe);
  queue = answer.catch(() => undefined);
  return answer;
}

/**
 * The lock covers the question and the write, so answers are recorded in the
 * order the questions were asked, also across processes.
 */
async function observe(): Promise<ChannelAnswer> {
  const { id } = await getOrCreateBackupSettings();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${CHECK_LOCK})`);
    const askedAt = new Date();
    let release: Release | null = null;
    let failure: ReleaseCheckError | null = null;
    try {
      release = await discoverRelease();
    } catch (error) {
      failure = error instanceof ReleaseCheckError ? error : new ReleaseCheckError("GITHUB_UPSTREAM_ERROR", "Could not check for updates.");
    }
    const current = (await tx.select().from(backupSettingsTable).where(eq(backupSettingsTable.id, id)).for("update"))[0]!;
    if (!failure && withdrawn(current, release)) failure = new ReleaseCheckError(WITHDRAWN.code, WITHDRAWN.message);
    const outcome = failure ? { failure: failure.code } : { release };
    await tx
      .update(backupSettingsTable)
      .set({ ...recordCheck(current, outcome, APP_VERSION, askedAt), updatedAt: new Date() })
      .where(eq(backupSettingsTable.id, id));
    return failure ? { release: null, failure } : { release, failure: null };
  });
}
