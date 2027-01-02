// The application's scripts and styles, compressed once and kept. Their names
// carry a fingerprint of the content, so a copy can be cached for a year.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip, gzipSync } from "node:zlib";
import type { RequestHandler } from "express";

const ASSET = /^\/assets\/[\w-][\w.-]*\.(js|css)$/;
/** The one page every address of the application answers with. */
const PAGE = /^\/(?!api\/)[\w/-]*$/;
const LARGE = 4096;
/** Up to here compressing takes about a millisecond and is done at once. */
const AT_ONCE = 64 * 1024;
/** Beyond this the processor time costs other people more than the bytes save. */
const TOO_LARGE = 4 * 1024 * 1024;
const FAST = { level: 1 };

/**
 * Large lists are sent compressed. Sign-in replies carry the anti-forgery token
 * and are left as they are, and the session cookie is not sent across sites.
 */
export const compressedReplies: RequestHandler = (req, res, next) => {
  if (req.method !== "GET" || req.path.startsWith("/auth/") || !req.acceptsEncodings("gzip")) return next();
  const plain = res.json.bind(res);
  res.json = (body: unknown) => {
    const text = JSON.stringify(body);
    if (text === undefined || res.getHeader("Content-Encoding")) return plain(body);
    if (text.length < LARGE || text.length > TOO_LARGE) {
      // Sent as already written out, so a large reply is not serialised twice.
      res.type("application/json; charset=utf-8");
      return res.send(text);
    }
    const send = (bytes: Buffer) => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Content-Length", bytes.length);
      res.vary("Accept-Encoding");
      res.end(bytes);
    };
    // The worker threads also check passwords: a small reply must not wait behind a burst of sign-ins.
    if (text.length <= AT_ONCE) send(gzipSync(text, FAST));
    else void promisify(gzip)(text, FAST).then(send, next);
    return res;
  };
  next();
};

const TYPES = { js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", html: "text/html; charset=utf-8" } as const;
const encoders = {
  br: (bytes: Buffer) => promisify(brotliCompress)(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }),
  gzip: (bytes: Buffer) => promisify(gzip)(bytes),
};

export function compressedAssets(staticDir: string): RequestHandler {
  const kept = new Map<string, Promise<Buffer>>();
  return async (req, res, next) => {
    const page = req.path === "/" || (PAGE.test(req.path) && Boolean(req.accepts(["html"])));
    const kind = (page ? "html" : ASSET.exec(req.path)?.[1]) as keyof typeof TYPES | undefined;
    const file = page ? "/index.html" : req.path;
    // Browsers list gzip first; Brotli is the smaller of the two.
    const encoding = req.acceptsEncodings("br") ? "br" : req.acceptsEncodings("gzip") ? "gzip" : null;
    if ((req.method !== "GET" && req.method !== "HEAD") || !kind || !encoding) return next();
    const key = `${encoding}:${file}`;
    let body = kept.get(key);
    if (!body) {
      body = readFile(path.join(staticDir, file)).then(encoders[encoding]);
      kept.set(key, body);
      body.catch(() => kept.delete(key));
    }
    try {
      const bytes = await body;
      res.setHeader("Content-Type", TYPES[kind]);
      res.setHeader("Content-Encoding", encoding);
      res.setHeader("Content-Length", bytes.length);
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Cache-Control", page ? "no-cache" : "public, max-age=31536000, immutable");
      res.end(bytes);
    } catch {
      next(); // No such file: the ordinary handlers answer.
    }
  };
}
