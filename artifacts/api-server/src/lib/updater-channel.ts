import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const PROTOCOL = 7;
const LIFETIME_MS = 120_000;
const MAX_RECORD = 4096;
const VERSION =
  /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/;
const REQUEST = "request-v7.json";
const inbox = () => process.env["MONDOIR_V7_INBOX"] || "/app/updater-inbox-v7";
const requestFile = () => path.join(inbox(), REQUEST);
type Row = Record<string, unknown>;

// A heartbeat only proves that the host is alive. A request also needs the
// separate writable inbox mount, which an installation can be missing.
export function inboxReady() {
  try {
    if (!fs.lstatSync(inbox()).isDirectory()) return false;
    fs.accessSync(inbox(), fs.constants.W_OK | fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function record(file: string): { data: Row; mtimeMs: number } | null {
  try {
    const descriptor = fs.openSync(
      file,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
    );
    try {
      const stat = fs.fstatSync(descriptor);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_RECORD)
        throw Error("Invalid updater record");
      const bytes = Buffer.alloc(MAX_RECORD + 1);
      const length = fs.readSync(descriptor, bytes, 0, bytes.length, 0);
      if (length !== stat.size) throw Error("Incomplete updater record");
      const data: unknown = JSON.parse(bytes.toString("utf8", 0, length));
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw Error("Invalid updater record");
      return { data: data as Row, mtimeMs: stat.mtimeMs };
    } finally {
      fs.closeSync(descriptor);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export function evaluateUpdaterHeartbeat(
  hb: Row,
  mtimeMs: number,
  nowMs = Date.now(),
) {
  const fresh = (at: number) => at <= nowMs && nowMs - at <= LIFETIME_MS;
  const active =
    // The file time has fractions of a millisecond, the clock does not.
    fresh(Math.floor(mtimeMs)) &&
    typeof hb.aliveAt === "string" &&
    fresh(Date.parse(hb.aliveAt));
  const protocolVersion =
    typeof hb.protocolVersion === "number" ? hb.protocolVersion : null;
  const applying = typeof hb.applying === "boolean" ? hb.applying : null;
  const manualRecoveryLocked =
    typeof hb.manualRecoveryLocked === "boolean"
      ? hb.manualRecoveryLocked
      : null;
  return {
    active,
    protocolVersion,
    applying,
    manualRecoveryLocked,
    supported:
      active &&
      protocolVersion === PROTOCOL &&
      applying !== null &&
      manualRecoveryLocked !== null,
  };
}

function parseOffer(raw: unknown) {
  if (!raw || typeof raw !== "object") return null;
  const { protocol, repo, version, tag, commit, nonce } = raw as Row;
  if (
    protocol !== PROTOCOL ||
    typeof repo !== "string" ||
    typeof version !== "string" ||
    !VERSION.test(version) ||
    tag !== `v${version}` ||
    typeof commit !== "string" ||
    !/^[0-9a-f]{40}$/.test(commit) ||
    typeof nonce !== "string" ||
    !/^[0-9a-f]{32}$/.test(nonce)
  )
    return null;
  return { protocol, repo, version, tag, commit, nonce };
}
type Offer = NonNullable<ReturnType<typeof parseOffer>>;

function readCapacity(value: unknown) {
  if (value === undefined) return null;
  if (!value || typeof value !== "object")
    throw Error("Invalid host capacity record");
  const { databaseBytes, dataBytes, requiredBytes, availableBytes } =
    value as Record<string, number>;
  if (
    ![databaseBytes, dataBytes, requiredBytes, availableBytes].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    requiredBytes <= 0 ||
    databaseBytes <= 0
  )
    throw Error("Invalid host capacity values");
  return { databaseBytes, dataBytes, requiredBytes, availableBytes };
}
const phases = new Set([
  "checking-space",
  "draining",
  "capturing",
  "restoring-database",
  "copying-files",
  "verifying",
  "verified",
  "committed",
  "rolled-back",
]);
function readProgress(row?: Row) {
  if (!row) return null;
  const { point, state, version, updatedAt } = row;
  if (
    typeof point !== "string" ||
    !/^mcm[a-f0-9]{24}$/.test(point) ||
    typeof state !== "string" ||
    !phases.has(state) ||
    typeof version !== "string" ||
    !VERSION.test(version) ||
    typeof updatedAt !== "string" ||
    !Number.isFinite(Date.parse(updatedAt))
  )
    throw Error("Invalid host recovery record");
  return { point, state, version, updatedAt };
}

export function readUpdaterState(
  dir = process.env["MONDOIR_V7_STATUS"] || "/app/updater-status-v7",
) {
  const source = record(path.join(dir, "heartbeat.json"));
  const hb = source?.data ?? {};
  const check = evaluateUpdaterHeartbeat(hb, source?.mtimeMs ?? 0);
  const offer = check.supported ? parseOffer(hb.offer) : null;
  const capacity = check.supported ? readCapacity(hb.capacity) : null;
  const queued = offer && record(requestFile())?.data.nonce === offer.nonce;
  const applying = check.applying === true;
  const pending = Boolean(queued || applying);
  const activeRequestId =
    typeof hb.activeRequestId === "string" ? hb.activeRequestId : null;
  const targetVersion =
    typeof hb.activeTargetVersion === "string"
      ? hb.activeTargetVersion
      : offer?.version;
  return {
    offer,
    capacity,
    recoveryNonce: capacity && offer ? offer.nonce : null,
    recoveryProgress: readProgress(
      record(path.join(dir, "recovery.json"))?.data,
    ),
    applying,
    pending,
    activeRequestId,
    manualRecoveryLocked: check.manualRecoveryLocked === true,
    pendingTrigger: pending ? { targetVersion } : null,
    hostUpdaterActive: check.active,
    hostUpdaterProtocolVersion: check.protocolVersion,
    hostUpdaterSupported: Boolean(offer),
    hostUpdaterInboxReady: inboxReady(),
    hostTelemetry: {
      dockerVersion: null,
      composeVersion: null,
      diskFreeGb: null,
    },
    lastUpdaterResult: record(path.join(dir, "status.json"))?.data ?? null,
  };
}

export function requestStage(offer: Offer) {
  const temp = path.join(inbox(), randomUUID());
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(offer));
    fs.fsyncSync(fd);
    fs.renameSync(temp, requestFile());
  } catch (error) {
    fs.unlinkSync(temp);
    throw error;
  } finally {
    fs.closeSync(fd);
  }
}
export function cancelStage() {
  fs.unlinkSync(requestFile());
}
