import { setTimeout as delay } from "node:timers/promises";
import { withCollection } from "@workspace/db";
import { reserveRuntime } from "./runtime-capacity";

export class ArchiveBusy extends Error {
  readonly statusCode = 429;
  readonly code = "RUNTIME_BUSY";
  constructor() {
    super("Another backup, recovery or upload is running. Retry shortly.");
  }
}
const WAIT_MS = 20_000;
const POLL_MS = 250;
/**
 * One archive at a time across every process: manual, scheduled, pre-upgrade
 * and pre-restore snapshots, verification, restore and off-site copies. The
 * slot is a session lock on the current lease. The same operation can enter
 * again, and a lost connection releases it.
 */
export function withArchiveSlot<T>(operation: () => Promise<T>, wait = WAIT_MS) {
  return withCollection(async () => {
    const deadline = performance.now() + wait;
    while (!(await reserveRuntime("recovery"))) {
      if (performance.now() >= deadline) throw new ArchiveBusy();
      await delay(POLL_MS);
    }
    return operation();
  });
}
