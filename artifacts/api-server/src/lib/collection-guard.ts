// Record numbers are reused after a restore, and browser tabs share one sign-in
// cookie. The application says which collection a page was loaded from, so a
// change prepared before a restore never lands on the restored records.
import type { RequestHandler } from "express";
import { sessionGeneration } from "@workspace/db";

export const COLLECTION_HEADER = "x-collection-generation";
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export const collectionGuard: RequestHandler = (req, res, next) => {
  const loaded = req.headers[COLLECTION_HEADER];
  if (SAFE.has(req.method) || loaded === undefined || String(loaded) === String(sessionGeneration())) return next();
  res.status(409).json({
    error: "The collection was restored from a backup while this page was open. Reload the page and check before repeating your change.",
    code: "COLLECTION_REPLACED",
  });
};
