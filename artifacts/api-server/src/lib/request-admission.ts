import type { Request, RequestHandler } from "express";
import { LANE_CLIENTS } from "@workspace/db";

export type Lane = keyof typeof LANE_CLIENTS;
export class ServerBusy extends Error {
  readonly statusCode = 503;
  readonly code = "SERVER_BUSY";
  constructor() {
    super("The server is busy. Retry shortly.");
  }
}
/** How long a request may wait for its lane, and how many may wait at once. */
const QUEUE: Record<Lane, { waiting: number; ms: number }> = {
  interactive: { waiting: 128, ms: 10_000 },
  bulk: { waiting: 64, ms: 10_000 },
  credentials: { waiting: 16, ms: 5_000 },
  recovery: { waiting: 4, ms: 5_000 },
};
/** Bounded first-in, first-out admission. A cancelled wait never runs. */
export class Gate {
  private active = 0;
  private readonly queue: (() => void)[] = [];
  constructor(
    private readonly max: number,
    private readonly waiting: number,
    private readonly ms: number,
  ) {}
  get load() {
    return { active: this.active, max: this.max, waiting: this.queue.length };
  }
  async enter(signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted();
    if (this.active >= this.max) await this.wait(signal);
    else this.active++;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      // The slot passes directly to the next request, so nobody can overtake.
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    };
  }
  private wait(signal: AbortSignal) {
    if (this.queue.length >= this.waiting) throw new ServerBusy();
    return new Promise<void>((resolve, reject) => {
      const settle = (error?: unknown) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancelled);
        const at = this.queue.indexOf(admit);
        if (at >= 0) this.queue.splice(at, 1);
        if (error) reject(error);
        else resolve();
      };
      const admit = () => settle();
      const cancelled = () => settle(signal.reason);
      const timer = setTimeout(() => settle(new ServerBusy()), this.ms);
      signal.addEventListener("abort", cancelled, { once: true });
      this.queue.push(admit);
    });
  }
}
const gate = (lane: Lane) =>
  new Gate(LANE_CLIENTS[lane], QUEUE[lane].waiting, QUEUE[lane].ms);
const gates: Record<Lane, Gate> = {
  interactive: gate("interactive"),
  bulk: gate("bulk"),
  credentials: gate("credentials"),
  recovery: gate("recovery"),
};
export const laneLoad = () =>
  Object.fromEntries(
    Object.entries(gates).map(([lane, g]) => [lane, g.load]),
  ) as Record<Lane, Gate["load"]>;

const CREDENTIALS =
  /^\/(auth\/(login|bootstrap|change-password)|users|users\/\d+\/reset-password)\/?$/i;
const RECOVERY = /^\/system\/backups\/(verify|restore|create)\/?$/i;
const PART = /^\/system\/backups\/uploads\/[^/]+\/?$/i;
const TRANSFER =
  /^\/(v1\/public|media\/[^/]+\/|documents\/|system\/export|system\/backups\/\d+\/download|reports\/[^/]+\/complete|migrations\/(parse|validate|commit))/i;
const UPLOAD = /^\/(media|documents)(\/upload)?\/?$/i;
/** A misjudged path costs waiting time, never permission. */
export function laneOf({ method, path }: Pick<Request, "method" | "path">): Lane {
  if (method === "POST") {
    if (CREDENTIALS.test(path)) return "credentials";
    if (RECOVERY.test(path)) return "recovery";
    if (UPLOAD.test(path)) return "bulk";
  }
  if (method === "PUT" && PART.test(path)) return "bulk";
  return TRANSFER.test(path) ? "bulk" : "interactive";
}
/** Take a lane before a database client. Held until the client has the reply. */
export const admission: RequestHandler = async (req, res, next) => {
  const gone = new AbortController();
  const stop = () => gone.abort();
  res.once("close", stop);
  const lane = laneOf(req);
  try {
    const leave = await gates[lane].enter(gone.signal);
    if (res.destroyed) leave();
    else {
      res.once("close", leave);
      res.once("finish", leave);
      res.locals.lane = lane;
      next();
    }
  } catch (error) {
    if (!(error instanceof ServerBusy)) return; // The client left the queue.
    refuse(res, error);
  }
};
export function refuse(res: Parameters<RequestHandler>[1], error: ServerBusy) {
  res.setHeader("Retry-After", "2");
  res
    .status(error.statusCode)
    .json({ error: error.message, code: error.code });
}
