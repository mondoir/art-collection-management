import type { Request } from "express";
import { and, eq, isNull, isNotNull, gt, sql } from "drizzle-orm";
import { db, filePublicationTable as files } from "@workspace/db";
import { withFileLock } from "./file-publication";
import { verifiedPair, removeEntry } from "./file-storage";
import {
  eligible,
  referenced,
  LOCK_ASSETS,
  original,
  recordRemoval,
} from "./file-reconciliation";
import { recordAuditEvent } from "./audit";
import { canStillRestore } from "./auth";

const PAGE_SIZE = 20;
const pending = and(
  isNull(files.deletedAt),
  isNotNull(files.quarantinedAt),
  eq(files.settled, true),
  sql`NOT ${referenced}`,
);
export async function quarantinePage(after?: string) {
  const rows = await db
    .select({ file: files, graceElapsed: sql<boolean>`${eligible}` })
    .from(files)
    .where(and(pending, after ? gt(files.id, after) : undefined))
    .orderBy(files.id)
    .limit(PAGE_SIZE);
  return rows.map(({ file, graceElapsed }) => ({
    id: file.id,
    digest: file.digest,
    source: file.published
      ? `${file.bucket}/${file.name}`
      : `.file-quarantine/${file.id}`,
    since: file.quarantinedAt!.toISOString(),
    graceElapsed,
  }));
}
export function removeQuarantinedFile(
  req: Request,
  id: string,
  digest: string,
) {
  return withFileLock(async () => {
    const candidate = and(
      pending,
      eligible,
      eq(files.id, id),
      eq(files.digest, digest),
    );
    // Persist intent and its actor before crossing the irreversible disk boundary.
    const approved = await db.transaction(async (tx) => {
      const [file] = await tx
        .select()
        .from(files)
        .where(candidate)
        .for("update");
      if (
        !file ||
        !(await canStillRestore(req.operator)) ||
        !(await verifiedPair(original(file), digest))
      )
        return false;
      await tx
        .update(files)
        .set({ approvedAt: new Date(), updatedAt: new Date() })
        .where(eq(files.id, id));
      await recordAuditEvent({
        tx,
        req,
        procedure: "Digital Asset Management",
        action: "APPROVE_FILE_REMOVAL",
        entityType: "file",
        summary: `Approved removal of ${id}`,
        details: { digest },
      });
      return true;
    });
    if (!approved) return false;
    return db.transaction(async (tx) => {
      await tx.execute(LOCK_ASSETS);
      const [file] = await tx
        .select()
        .from(files)
        .where(and(candidate, isNotNull(files.approvedAt)))
        .for("update");
      if (
        !file ||
        !(await verifiedPair(original(file), digest)) ||
        !(await canStillRestore(req.operator))
      )
        return false;
      await removeEntry(original(file));
      await recordRemoval(tx, file);
      return true;
    });
  });
}
