import type { RequestHandler, Response } from "express";
import { MaintenanceBusy, PoolBusy, withCollection } from "@workspace/db";
import { logger } from "./logger";
import { refuse, ServerBusy, type Lane } from "./request-admission";

// Interactive work is short. A blocked statement must not keep its client.
const STATEMENT_MS: Partial<Record<Lane, number>> = {
  interactive: 60_000,
  credentials: 15_000,
};
/**
 * End the database lease before a long reply, once every query is done. The
 * lane stays occupied, so slow readers are still counted.
 */
export function releaseCollection(res: Response) {
  (res.locals.releaseCollection as (() => void) | undefined)?.();
}
// Authenticate only after admission. Even GETs can refresh sessions or log access.
export const maintenanceRequest: RequestHandler = async (_req, res, next) => {
  const controller = new AbortController();
  const gone = () => {
    if (!res.writableFinished) controller.abort();
  };
  // A request that is cancelled while it waits for a client must not start.
  res.once("close", gone);
  try {
    await withCollection(
      () =>
        new Promise<void>((resolve) => {
          if (res.destroyed) {
            controller.abort();
            resolve();
            return;
          }
          res.locals.releaseCollection = () => {
            res.off("close", gone);
            resolve();
          };
          // The reply is complete here. The client may still be reading it.
          res.once("prefinish", () => setImmediate(resolve));
          res.once("close", resolve);
          next();
        }),
      {
        signal: controller.signal,
        statementMs: STATEMENT_MS[res.locals.lane as Lane],
      },
    );
  } catch (error) {
    if (res.headersSent || res.destroyed) {
      if (!controller.signal.aborted)
        logger.error(
          { err: error },
          "Collection connection closed during maintenance admission",
        );
      return;
    }
    if (error instanceof MaintenanceBusy) {
      res.setHeader("Retry-After", "5");
      res
        .status(503)
        .json({
          code: "MAINTENANCE_RESTORE_IN_PROGRESS",
          error: error.message,
        });
      return;
    }
    if (error instanceof PoolBusy) {
      refuse(res, new ServerBusy());
      return;
    }
    next(error);
  }
};
