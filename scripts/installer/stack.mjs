// Docker Compose, as the wizard needs it.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { readEnv } from "./env-file.mjs";

function run(root, args, timeout = 15_000) {
  return new Promise((resolve) => {
    execFile("docker", args, { timeout, cwd: root }, (error, stdout, stderr) =>
      resolve({
        ok: !error,
        stdout: String(stdout ?? "").trim(),
        stderr: String(stderr ?? "").trim(),
      }),
    );
  });
}
export async function checkSystem(root) {
  const none = { ok: false, stdout: "" };
  const client = await run(root, ["--version"]);
  const [engine, compose] = client.ok
    ? await Promise.all([
        run(root, ["info", "--format", "{{.ServerVersion}}"]),
        run(root, ["compose", "version", "--short"]),
      ])
    : [none, none];
  return {
    dockerInstalled: client.ok,
    dockerVersion: client.stdout,
    dockerRunning: engine.ok,
    dockerServerVersion: engine.stdout,
    composeAvailable: compose.ok,
    composeVersion: compose.stdout,
    hasComposeFile: fs.existsSync(path.join(root, "docker-compose.yml")),
  };
}
function portIsFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}
/** Reasons to stop before anything is written. */
export async function refuseUnsafeStart(root, port) {
  const name = (process.env["COMPOSE_PROJECT_NAME"] || path.basename(root))
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .replace(/^[_-]+/, "");
  if (!readEnv(root)) {
    const volume = await run(root, ["volume", "inspect", `${name}_pgdata`]);
    if (volume.ok)
      throw new Error(
        `A database of an earlier installation exists (Docker volume ${name}_pgdata), but its .env file is missing. Put the original .env back. New secrets would lock you out of that collection.`,
      );
  }
  const running = readEnv(root)
    ? await run(root, ["compose", "ps", "--status", "running", "-q"])
    : { stdout: "" };
  const unchanged = readEnv(root)?.get("MONDOIR_CM_PORT") === String(port);
  if (!(running.stdout && unchanged) && !(await portIsFree(port)))
    throw new Error(
      `Port ${port} is already used by another program. Choose another port.`,
    );
}
export function startStack(root, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["compose", "up", "-d", "--build"], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (d) => String(d).split("\n").forEach(onLine));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(
            new Error(
              `Docker Compose stopped with code ${code}. The messages below say why. Nothing was removed; correct the problem and start again.`,
            ),
          ),
    );
  });
}
export async function waitForHealth(port, seconds) {
  for (let i = 0; i < seconds; i++) {
    const ready = await fetch(`http://127.0.0.1:${port}/api/healthz`, {
      signal: AbortSignal.timeout(5_000),
    }).then(
      (res) => res.ok,
      () => false,
    );
    if (ready) return true;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return false;
}
/** The one-time token, or null when this collection already has an administrator. */
export async function setupToken(root, port) {
  const status = await fetch(`http://127.0.0.1:${port}/api/auth/setup-status`, {
    signal: AbortSignal.timeout(5_000),
  }).then((res) => res.json());
  if (!status.needsBootstrap) return null;
  const logs = await run(root, [
    "compose",
    "logs",
    "--no-log-prefix",
    "--tail",
    "200",
    "collection-manager",
  ]);
  const found = [
    ...logs.stdout.matchAll(/"setupToken"\s*:\s*"([A-Za-z0-9_-]{12,})"/g),
  ].at(-1);
  if (!found)
    throw new Error(
      "The application is running, but its setup token is not in the recent log. Run: docker compose restart collection-manager, then open this wizard again.",
    );
  return found[1];
}
