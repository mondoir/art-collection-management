import { createHash } from "node:crypto";
import type { RequestHandler } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
const maxBuckets = 10_000,
  windowLock = 327113;
type Policy = { windowMs: number; max: number; label: string };
// Never evict a live window: capacity pressure must not reset an existing quota.
export async function consume(policy: Policy, ip: string) {
  const bucket = createHash("sha256")
    .update(`${policy.label}:${ip}`)
    .digest("hex");
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${windowLock})`);
    await tx.execute(
      sql`delete from runtime_windows where bucket in(select bucket from runtime_windows where expires_at<=now() order by expires_at limit 128)`,
    );
    const result =
      await tx.execute(sql`insert into runtime_windows(bucket,hits,expires_at)
 select ${bucket},1,now()+${policy.windowMs}::int*interval '1 millisecond'
 where exists(select 1 from runtime_windows where bucket=${bucket}) or (select count(*) from runtime_windows)<${maxBuckets}
 on conflict(bucket) do update set updated_at=now(),hits=case when runtime_windows.expires_at<=now() then 1 else least(runtime_windows.hits+1,${policy.max + 1}) end,
 expires_at=case when runtime_windows.expires_at<=now() then excluded.expires_at else runtime_windows.expires_at end
 returning hits,ceil(extract(epoch from expires_at-now()))::int as seconds`);
    const row = result.rows[0];
    return !row
      ? 1
      : Number(row.hits) > policy.max
        ? Math.max(1, Number(row.seconds))
        : 0;
  });
}
export function createRateLimiter(policy: Policy): RequestHandler {
  return async (req, res, next) => {
    try {
      const retry = await consume(
        policy,
        req.ip || req.socket.remoteAddress || "unknown",
      );
      if (!retry) {
        next();
        return;
      }
      res.setHeader("Retry-After", String(retry));
      res
        .status(429)
        .json({
          error: `Too many requests to ${policy.label}. Please retry in ${retry} seconds.`,
          code: "RATE_LIMITED",
        });
    } catch (error) {
      next(error);
    }
  };
}
