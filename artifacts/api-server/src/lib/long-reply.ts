import type { RequestHandler, Response } from "express";

/**
 * Work on a large backup can take longer than a proxy waits for the first
 * byte. A client that asks for this format gets a line every few seconds and
 * the ordinary status and body in the last line. Everyone else is unaffected.
 */
export const LINES = "application/x-ndjson";
const EVERY_MS = 5_000;
export interface Progress {
  done: number;
  total: number;
}
export function reportProgress(res: Response, done: number, total: number) {
  res.locals.progress = { done, total } satisfies Progress;
}
export const longReply: RequestHandler = (req, res, next) => {
  if (!req.headers.accept?.includes(LINES)) {
    next();
    return;
  }
  const json = res.json.bind(res);
  const setHeader = res.setHeader.bind(res);
  let started = false;
  const timer = setInterval(() => {
    // While the request still arrives, the stalled transfer rule applies to it.
    if (!req.complete) return;
    if (!started) {
      // Buffering in a proxy would defeat the purpose.
      setHeader("Content-Type", LINES);
      setHeader("X-Accel-Buffering", "no");
      res.writeHead(200);
      started = true;
    }
    const progress = res.locals.progress as Progress | undefined;
    res.write(JSON.stringify(progress ? { progress } : {}) + "\n");
  }, EVERY_MS);
  // The status line has been sent. The real one travels in the last line.
  res.setHeader = (name, value) => (started ? res : setHeader(name, value));
  res.json = (body) => {
    clearInterval(timer);
    if (!started) return json(body);
    res.end(JSON.stringify({ status: res.locals.finalStatus ?? 200, body }) + "\n");
    return res;
  };
  const status = res.status.bind(res);
  res.status = (code) => {
    res.locals.finalStatus = code;
    return started ? res : status(code);
  };
  res.once("close", () => clearInterval(timer));
  next();
};
