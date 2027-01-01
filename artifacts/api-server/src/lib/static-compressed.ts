// The application's scripts and styles, compressed once and kept. Their names
// carry a fingerprint of the content, so a copy can be cached for a year.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import type { RequestHandler } from "express";

const ASSET = /^\/assets\/[\w-][\w.-]*\.(js|css)$/;
const TYPES = { js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8" } as const;
const encoders = {
  br: (bytes: Buffer) => promisify(brotliCompress)(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }),
  gzip: (bytes: Buffer) => promisify(gzip)(bytes),
};

export function compressedAssets(staticDir: string): RequestHandler {
  const kept = new Map<string, Promise<Buffer>>();
  return async (req, res, next) => {
    const kind = ASSET.exec(req.path)?.[1] as keyof typeof TYPES | undefined;
    // Browsers list gzip first; Brotli is the smaller of the two.
    const encoding = req.acceptsEncodings("br") ? "br" : req.acceptsEncodings("gzip") ? "gzip" : null;
    if ((req.method !== "GET" && req.method !== "HEAD") || !kind || !encoding) return next();
    const key = `${encoding}:${req.path}`;
    let body = kept.get(key);
    if (!body) {
      body = readFile(path.join(staticDir, req.path)).then(encoders[encoding]);
      kept.set(key, body);
      body.catch(() => kept.delete(key));
    }
    try {
      const bytes = await body;
      res.setHeader("Content-Type", TYPES[kind]);
      res.setHeader("Content-Encoding", encoding);
      res.setHeader("Content-Length", bytes.length);
      res.setHeader("Vary", "Accept-Encoding");
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.end(bytes);
    } catch {
      next(); // No such file: the ordinary handlers answer.
    }
  };
}
