#!/usr/bin/env node
import { activeCodes } from "../lib/currency-catalogue.mjs";
/**
 * Graphical setup wizard. No dependencies. Needs Node.js 20 or later; computers
 * without it use `install.sh` or `install.ps1`, which the launchers choose.
 * It listens on the loopback address only and never asks for root.
 */
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAccess, isLocal } from "./installer/access.mjs";
import { createInstallation, readSettings } from "./installer/installation.mjs";
import { checkSystem } from "./installer/stack.mjs";

export { mergeAndWriteSecureEnv } from "./installer/env-file.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const DEFAULT_PORT = 18480;
const MAX_BODY_BYTES = 4096;
const CLOSE_AFTER_MS = 5 * 60_000;

class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
async function readBody(req) {
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? ""))
    throw new Refusal(415, "Content-Type must be application/json.");
  const chunks = [];
  let bytes = 0;
  // Keep the connection: a refused body still needs its answer.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES)
      throw new Refusal(413, "Request payload too large.");
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // Refused below, like any other body that is not an object.
  }
  throw new Refusal(400, "Request body must be a JSON object.");
}
function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

export function createWizard({ root = ROOT, lifetimeMs } = {}) {
  const access = createAccess(lifetimeMs);
  const close = () => {
    installation.forget();
    server.close();
    server.closeAllConnections();
  };
  const installation = createInstallation(root, () =>
    setTimeout(close, CLOSE_AFTER_MS).unref(),
  );
  const routes = {
    "GET /": (_req, res) => {
      const nonce = crypto.randomBytes(16).toString("base64");
      res.setHeader(
        "Content-Security-Policy",
        `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      );
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        fs
          .readFileSync(path.join(HERE, "installer/wizard.html"), "utf8")
          .replaceAll("{{nonce}}", nonce),
      );
    },
    "GET /api/check": async (_req, res) =>
      json(res, 200, {
        ...(await checkSystem(root)),
        currencies: activeCodes,
      }),
    "GET /api/status": (_req, res) => json(res, 200, installation.view()),
    "POST /api/close": (_req, res) => {
      if (installation.busy)
        throw new Refusal(409, "Wait until the installation has finished.");
      res.once("finish", close);
      json(res, 200, { closed: true });
    },
    "POST /api/install": async (req, res) => {
      if (installation.busy)
        throw new Refusal(409, "Installation already in progress.");
      installation.claim();
      try {
        const { settings, error } = readSettings(await readBody(req));
        if (error) throw new Refusal(400, error);
        void installation.run(settings);
      } catch (err) {
        installation.release();
        throw err;
      }
      json(res, 202, { started: true });
    },
  };
  async function handle(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!isLocal(req.headers, server.address()?.port))
      throw new Refusal(403, "Forbidden host or origin.");
    const [pathname, query] = String(req.url).split("?", 2);
    if (req.method === "GET" && pathname === "/auth") {
      const cookie = access.redeem(new URLSearchParams(query).get("code"));
      if (!cookie)
        throw new Refusal(
          403,
          "This link is invalid, expired or already used. Close the wizard and start it again.",
        );
      res.writeHead(302, { "Set-Cookie": cookie, Location: "/" }).end();
      return;
    }
    if (!access.allows(req.headers.cookie))
      throw new Refusal(403, "Missing or invalid installer session.");
    const route = routes[`${req.method} ${pathname}`];
    if (!route) throw new Refusal(404, "Not found.");
    await route(req, res);
  }
  // One bad request must never stop an installation that is running.
  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      const refused = err instanceof Refusal;
      if (!refused) console.error("[wizard] Request failed:", err.message);
      if (res.headersSent) return res.destroy();
      if (err.status === 413) res.setHeader("Connection", "close");
      json(res, refused ? err.status : 500, {
        error: refused ? err.message : "The wizard could not do this.",
      });
    });
  });
  return { server, code: access.code };
}

function openBrowser(url) {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
        : ["xdg-open", [url]];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  // The address is printed as well, so a computer without a browser still works.
  child.on("error", () =>
    console.log("  No browser could be opened. Use the address above."),
  );
  child.unref();
}
function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve(server.address().port);
    });
  });
}
async function main() {
  const asked = process.env["MONDOIR_INSTALLER_PORT"];
  const { server, code } = createWizard();
  const port = await listen(server, Number(asked ?? DEFAULT_PORT)).catch(
    (err) => {
      if (err.code !== "EADDRINUSE" || asked) throw err;
      console.log(`  Port ${DEFAULT_PORT} is in use. Choosing another one.`);
      return listen(server, 0);
    },
  );
  const url = `http://127.0.0.1:${port}/auth?code=${code}`;
  console.log(`
  Mondoir Collection Manager setup wizard

  Open this address on this computer. It works once, for ten minutes:
  ${url}

  Keep this window open. Press Ctrl+C to stop the wizard.
`);
  if (process.env["MONDOIR_NO_OPEN_BROWSER"] !== "1") openBrowser(url);
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((err) => {
    console.error(`The setup wizard could not start: ${err.message}`);
    process.exitCode = 1;
  });
