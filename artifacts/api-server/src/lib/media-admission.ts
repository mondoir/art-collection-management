import type { Request, Response } from "express";
import { db, sessionGeneration } from "@workspace/db";
import { sql } from "drizzle-orm";
const MEDIA_SLOTS = 4,
  KEY_SLOTS = 2,
  GLOBAL_LOCK = -1682397,
  KEY_LOCK = -1682400;
// Advisory locks live on the current HTTP collection lease, across workers, until finish or disconnect.
async function claim(namespace: number, slot: number) {
  const result = await db.execute(
    sql`select pg_try_advisory_lock(${namespace}::int,${slot}::int) as ok`,
  );
  return result.rows[0]?.ok === true;
}
function busy(): never {
  throw Object.assign(new Error("Image capacity is busy. Retry shortly."), {
    code: "MEDIA_BUSY",
    statusCode: 429,
  });
}
export async function reserveMedia(key?: number, direct = false) {
  sessionGeneration();

  if (key !== undefined) {
    let allowed = false;
    for (let i = 0; i < (direct ? 1 : KEY_SLOTS); i++) {
      if (await claim(direct ? KEY_LOCK - KEY_SLOTS : KEY_LOCK - i, key)) {
        allowed = true;
        break;
      }
    }
    if (!allowed) busy();
  }
  let admitted = false;
  for (let i = 0; i < MEDIA_SLOTS; i++) {
    if (await claim(GLOBAL_LOCK, i)) {
      admitted = true;
      break;
    }
  }
  if (!admitted) busy();
}
export async function mediaAdmission(
  req: Request,
  res: Response,
  direct = false,
) {
  await reserveMedia(res.locals.mediaKey as number | undefined, direct);
  const abort = new AbortController();
  const stop = () => abort.abort();
  res.once("close", stop);
  req.once("aborted", stop);
  if (req.aborted || res.destroyed) stop();
  return abort.signal;
}
