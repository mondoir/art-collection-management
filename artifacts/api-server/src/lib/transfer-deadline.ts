import type { Request, RequestHandler, Response } from "express";
import { logger } from "./logger";

export interface TransferPolicy {
  windowMs: number;
  minimumBytes: number;
}
// Slower than any usable connection, and fast enough that one byte a minute
// cannot hold a lane.
const POLICY: TransferPolicy = { windowMs: 30_000, minimumBytes: 16 * 1024 };
/** The rest of the body has not arrived, and this process has room for it. */
const awaiting = (req: Request) =>
  !req.complete && req.readableLength < req.readableHighWaterMark;
/** Bytes that left this process, without those the peer has not accepted. */
const sent = (res: Response) =>
  (res.socket?.bytesWritten ?? 0) - (res.socket?.writableLength ?? 0);
/**
 * What the system has not taken yet of the write in progress. Node counts one
 * large write as pending until its last byte leaves, so without this a client
 * that reads a large file steadily looks the same as one that does not read.
 * Node's own socket timeout uses the same number and has no public name for it.
 */
const queued = (res: Response) =>
  (res.socket as { _handle?: { writeQueueSize?: number } } | null)?._handle
    ?.writeQueueSize ?? 0;
/**
 * End a transfer that makes no real progress. Time spent working or waiting in
 * a queue does not count: only an upload that is still arriving, or a reply
 * that the client is not reading.
 */
export function transferDeadline(policy = POLICY): RequestHandler {
  return (req, res, next) => {
    let input = req.socket.bytesRead;
    let output = sent(res);
    let queue = queued(res);
    let waiting = false;
    const timer = setInterval(() => {
      const uploading = !res.headersSent && awaiting(req);
      const pending = (res.socket?.writableLength ?? 0) > 0;
      // A reply that began during this window has not had a whole one yet.
      const blocked = pending && waiting;
      waiting = pending;
      const read = req.socket.bytesRead - input;
      const done = sent(res) - output;
      const left = queued(res);
      const wrote = done + Math.max(0, queue - left);
      input += read;
      output += done;
      queue = left;
      if (
        (uploading && read < policy.minimumBytes) ||
        (blocked && wrote < policy.minimumBytes)
      ) {
        clearInterval(timer);
        logger.warn(
          { requestId: req.id, uploading, blocked },
          "Closed a stalled transfer",
        );
        req.destroy();
      }
    }, policy.windowMs);
    timer.unref();
    res.once("close", () => clearInterval(timer));
    next();
  };
}
