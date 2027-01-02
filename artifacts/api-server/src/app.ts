import {registerConflict} from "./lib/register-conflict";
import fs from "node:fs";
import path from "node:path";
import express, { type Express, type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { maintenanceRequest } from "./lib/maintenance-request";
import { admission } from "./lib/request-admission";
import { transferDeadline } from "./lib/transfer-deadline";
import healthRouter from "./routes/health";
import { attachOperator } from "./lib/auth";
import { collectionGuard } from "./lib/collection-guard";
import { extractPgUniqueConflictMessage } from "./lib/validators";
import { proxyTrust } from "./lib/network-address";
import { enforceNetwork } from "./lib/network-policy";
import { compressedAssets, compressedReplies } from "./lib/static-compressed";

const app: Express = express();

app.disable("x-powered-by");

// Forwarded addresses are believed only from listed proxies, or for a configured hop count (N10).
app.set("trust proxy", proxyTrust().setting);

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'self'",
    ].join("; "),
  );
  if (process.env["NODE_ENV"] === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// Explicit CORS origin allow-list (never reflect arbitrary origins with credentials)
const configuredOrigins = (process.env["ALLOWED_ORIGINS"] || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Same-origin requests or curl/server-to-server have no Origin header
      if (!origin) {
        callback(null, true);
        return;
      }
      if (configuredOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      if (
        process.env["NODE_ENV"] !== "production" &&
        (origin.startsWith("http://localhost:") ||
          origin.startsWith("http://127.0.0.1:") ||
          origin.endsWith(".repl.co"))
      ) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  }),
);

app.use(cookieParser());
app.use("/api",(_req,res,next)=>{res.setHeader("Cache-Control","private, no-store");next()});
app.use("/api", compressedReplies);
app.use("/api", healthRouter, transferDeadline());

// Tight 1 MB default JSON body limit; skip paths that declare their own larger per-route parsers (N2)
const LARGE_BODY_PATHS = new Set([
  "/api/media",
  "/api/media/upload",
  "/api/documents",
  "/api/documents/upload",
  "/api/system/backups/verify",
  "/api/system/backups/restore",
  "/api/migrations/parse",
  "/api/migrations/validate",
  "/api/migrations/commit",
]);
const defaultJsonParser = express.json({ limit: "1mb" });
const translationsJsonParser = express.json({ limit: "2.5mb" });
app.use((req, res, next) => {
  if (LARGE_BODY_PATHS.has(req.path)) {
    next();
    return;
  }
  // L2: Full CJK translation packs can exceed 1 MB; match the client's 2 MB allowance cleanly
  if (req.path.startsWith("/api/settings/translations")) {
    translationsJsonParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
// Small bodies are complete here. A slow sender has not taken a lane or a client.
app.use("/api", admission, maintenanceRequest, attachOperator, enforceNetwork, collectionGuard);

app.use("/api", router);
app.use("/api", (_req: Request, res: Response) => {
  res.status(404).json({ error: "API route not found", code: "NOT_FOUND" });
});

// Production static SPA serving (serves /app/public inside Docker image)
const staticDir =
  process.env["MONDOIR_CM_PUBLIC_DIR"] ||
  (fs.existsSync("/app/public/index.html") ? "/app/public" : null);

if (staticDir && fs.existsSync(path.join(staticDir, "index.html"))) {
  app.use(compressedAssets(staticDir));
  app.use(
    express.static(staticDir, {
      index: "index.html",
      maxAge: "7d",
      setHeaders(res, filePath) {
        if (filePath.endsWith(".html")) {
          res.setHeader("Cache-Control", "no-cache");
        }
      },
    }),
  );
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(path.join(staticDir, "index.html"));
  });
}

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const bodyErr = err as { type?: string; status?: number; statusCode?: number; code?: string; message?: string } | null;
  // L2: Return 413 for oversized payloads and 400 for malformed JSON bodies instead of 500
  if (bodyErr?.type === "entity.too.large" || bodyErr?.status === 413 || bodyErr?.statusCode === 413) {
    res.status(413).json({
      error: "Request payload exceeds the maximum allowed size.",
      code: "PAYLOAD_TOO_LARGE",
    });
    return;
  }
  if (bodyErr?.status===415){res.status(415).json({error:"Unsupported request encoding.",code:"UNSUPPORTED_ENCODING"});return;}
  if (bodyErr?.type === "entity.parse.failed" || (err instanceof SyntaxError && bodyErr?.status === 400)) {
    res.status(400).json({
      error: "Malformed JSON request body.",
      code: "INVALID_JSON",
    });
    return;
  }
  if(((err as {cause?:{code?:string}}|null)?.cause?.code??bodyErr?.code)==="MC002"){
    res.status(409).json({error:"The artwork is no longer available for this custody operation.",code:"CUSTODY_LOCKED"});return;
  }
  if(((err as {cause?:{code?:string}}|null)?.cause?.code??bodyErr?.code)==="MC003"){
    res.status(409).json({error:"The receipt or return conflicts with existing custody evidence.",code:"RECEIPT_DISCREPANCY"});return;
  }
  const dateErr=(err as {cause?:{code?:string;message?:string}}|null)?.cause??bodyErr;
  if(dateErr?.code==="MC004"){res.status(400).json({error:dateErr.message,code:"INVALID_DATE"});return;}
  if(((err as {cause?:{code?:string}}|null)?.cause?.code??bodyErr?.code)==="57014"){
    res.setHeader("Retry-After","5");
    res.status(503).json({error:"The request took too long. Retry shortly.",code:"REQUEST_TIMEOUT"});return;
  }
  const arrival=(err as {cause?:{code?:string;message?:string}}|null)?.cause??bodyErr;
  if(arrival?.code==="MR004"){res.status(409).json({error:arrival.message,code:"RECEIPT_OVERLAP"});return;}
  // Two changes that needed each other's records: one was rolled back in full.
  if(arrival?.code==="40P01"){res.status(409).json({error:"Another change to these records was in progress. Nothing was saved. Try again.",code:"RECORD_BUSY"});return;}
  const conflict=registerConflict(err);
  if(conflict){res.status(409).json(conflict);return;}
  const conflictMessage = extractPgUniqueConflictMessage(err);
  if (conflictMessage) {
    res.status(409).json({
      error: conflictMessage,
      code: "DUPLICATE_CONFLICT",
    });
    return;
  }
  const domainErr = bodyErr;
  if (
    domainErr &&
    typeof domainErr.statusCode === "number" &&
    domainErr.statusCode >= 400 &&
    domainErr.statusCode < 500 &&
    typeof domainErr.code === "string"
  ) {
    res.status(domainErr.statusCode).json({
      error: domainErr.message || "Request rejected.",
      code: domainErr.code,
      // The parties of one name, for the person who has to say which is meant.
      candidates: (domainErr as { candidates?: unknown }).candidates,
    });
    return;
  }
  req.log.error({ err }, "Unhandled API error");
  res.status(500).json({
    error: "An internal server error occurred.",
    code: "INTERNAL_ERROR",
  });
});

export default app;
