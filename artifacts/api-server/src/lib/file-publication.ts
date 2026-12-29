import { randomUUID, createHash } from "node:crypto";
import { link, open } from "node:fs/promises";
import {
  db,
  filePublicationTable as files,
  withCollection,
} from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import {
  paths,
  stat,
  STAGING,
  syncDir,
  prepareStorage,
  type FileKey,
} from "./file-storage";
import { reconcileFiles } from "./file-reconciliation";
import { logger } from "./logger";

// The collection lease pins this session until all disk and DB work finishes.
// All locks are also released by the lease if the backend disconnects.
const FILE_LOCK = 8842302;
export function withFileLock<T>(operation: () => Promise<T>) {
  return withCollection(async () => {
    await db.execute(sql`SELECT pg_advisory_lock(${FILE_LOCK})`);
    try {
      return await operation();
    } finally {
      await db.execute(sql`SELECT pg_advisory_unlock(${FILE_LOCK})`);
    }
  });
}
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Stage = (
  bucket: "media" | "documents",
  name: string,
  data: Buffer | VerifiedStream,
) => Promise<string>;
/** Content that is written while it is read, and must match this digest. */
export interface VerifiedStream {
  digest: string;
  read(): AsyncIterable<Buffer>;
}
export function publishFiles<T>(
  prepare: (stage: Stage) => Promise<(tx: Tx) => Promise<T>>,
  replaceCollection = false,
) {
  return withFileLock(async () => {
    await prepareStorage();
    const batch: FileKey[] = [];
    const stage: Stage = async (bucket, name, data) => {
      const key = { bucket, name, id: randomUUID() };
      const target = paths(key);
      if ((await stat(target.stage)) || (await stat(target.final)))
        throw new Error("Refusing to adopt an existing file");
      const digest = Buffer.isBuffer(data)
        ? createHash("sha256").update(data).digest("hex")
        : data.digest;
      // An insert that survives rollback makes even a partial write discoverable.
      await db.insert(files).values({ ...key, digest });
      batch.push(key);
      const handle = await open(target.stage, "wx", 0o600);
      try {
        if (Buffer.isBuffer(data)) await handle.writeFile(data);
        else {
          const hash = createHash("sha256");
          for await (const chunk of data.read()) {
            hash.update(chunk);
            await handle.writeFile(chunk);
          }
          if (hash.digest("hex") !== digest)
            throw new Error("A file changed while it was copied");
        }
        await handle.sync();
      } finally {
        await handle.close();
      }
      return digest;
    };
    try {
      const commit = await prepare(stage);
      await syncDir(STAGING);
      return await db.transaction(async (tx) => {
        const result = await commit(tx);
        const dirs = new Set<string>();
        for (const key of batch) {
          const { stage, final, dir } = paths(key);
          await link(stage, final);
          dirs.add(dir);
          await tx
            .update(files)
            .set({ published: true, updatedAt: new Date() })
            .where(eq(files.id, key.id));
        }
        for (const dir of dirs) await syncDir(dir);
        return result;
      });
    } finally {
      // Never infer rollback from an exception. Even a lost COMMIT response can
      // mean the data is live. Startup can retry if the original lease is lost.
      try {
        await reconcileFiles(replaceCollection ? undefined : batch);
      } catch (error) {
        logger.error(
          { err: error },
          "File settlement deferred until reconciliation",
        );
      }
    }
  });
}
