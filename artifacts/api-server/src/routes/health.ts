import { Router, type IRouter, type Request } from "express";
import { collectionPhase } from "@workspace/db";
import { laneLoad } from "../lib/request-admission";
import { APP_VERSION } from "../lib/version";

// Mounted before admission: these answers never wait for ordinary work.
const router: IRouter = Router();
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const local = (req: Request) => LOOPBACK.has(req.socket.remoteAddress ?? "");

/** Liveness: this process answers. It says nothing about the database. */
router.get("/livez", (_req, res) => {
  res.json({ status: "ok" });
});

let probe: Promise<string> | undefined;
/** Share only the in-flight read. Completed results can outlive a restore transition. */
function phase() {
  probe ??= collectionPhase().finally(() => {
    probe = undefined;
  });
  return probe;
}
/**
 * Readiness: the database answers and no recovery owns the collection. Load
 * is reported and does not fail the check, because a restart would not help.
 */
router.get("/healthz", async (req, res) => {
  const detail = local(req) ? { version: APP_VERSION, lanes: laneLoad() } : {};
  try {
    if ((await phase()) === "idle") {
      res.json({ status: "ok", ...detail });
      return;
    }
    res.setHeader("Retry-After", "5");
    res
      .status(503)
      .json({ status: "maintenance", code: "MAINTENANCE_RESTORE_IN_PROGRESS", ...detail });
  } catch {
    res.status(503).json({ status: "error", code: "DB_UNAVAILABLE", ...detail });
  }
});

export default router;
