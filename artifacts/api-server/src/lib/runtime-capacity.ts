import { setTimeout as delay } from "node:timers/promises";
import { db, sessionGeneration } from "@workspace/db";
import { sql } from "drizzle-orm";
import type { RequestHandler } from "express";
const scopes = {
  credentials: { namespace: -1782230, max: 4 },
  recovery: { namespace: -1782231, max: 1 },
};
export async function reserveRuntime(scope: keyof typeof scopes) {
  sessionGeneration();
  const { namespace, max } = scopes[scope];
  for (let i = 0; i < max; i++) {
    const result = await db.execute(
      sql`select pg_try_advisory_lock(${namespace}::int,${i}::int) as admitted`,
    );
    if (result.rows[0]?.admitted) return true;
  }
  return false;
}
export function capacity(scope: keyof typeof scopes): RequestHandler {
  return async (_req, res, next) => {
    try {
      // Serialize a short burst without losing lockout accounting. The connection pool bounds waiters.
      const deadline = performance.now() + (scope === "credentials" ? 2000 : 0);
      do {
        if (res.destroyed) return;
        if (await reserveRuntime(scope)) {
          next();
          return;
        }
        if (performance.now() >= deadline) break;
        await delay(50);
      } while (performance.now() < deadline);
      res.setHeader("Retry-After", "2");
      res.status(429).json({
        error: "Capacity is busy. Retry shortly.",
        code: "RUNTIME_BUSY",
      });
    } catch (error) {
      next(error);
    }
  };
}
