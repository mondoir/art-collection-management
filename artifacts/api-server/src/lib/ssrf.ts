import dns from "node:dns/promises";
import net from "node:net";

const ALLOWED_BACKUP_HOST_SUFFIXES = [
  ".amazonaws.com",
  ".r2.cloudflarestorage.com",
  ".backblazeb2.com",
  ".wasabisys.com",
  ".digitaloceanspaces.com",
  "storage.googleapis.com",
];

const blocked = new net.BlockList();
for (const cidr of [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/3",
]) {
  const [base, bits] = cidr.split("/");
  blocked.addSubnet(base!, Number(bits));
}
const globalV6 = new net.BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
blocked.addSubnet("2001::", 23, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");
blocked.addSubnet("3fff::", 20, "ipv6");
export function isPrivateOrReservedIp(ip: string) {
  if (net.isIPv4(ip)) return blocked.check(ip);
  return (
    !net.isIPv6(ip) ||
    ip.includes("%") ||
    !globalV6.check(ip, "ipv6") ||
    blocked.check(ip, "ipv6")
  );
}
export type Destination = "backup" | "manifest" | "diagnostics" | "vocabulary";
const DNS_TIMEOUT = 4000;
async function resolve(hostname: string, signal: AbortSignal) {
  signal.throwIfAborted();
  let reject!: (error: Error) => void;
  const promise = new Promise<never>((_, fail) => {
    reject = fail;
  });
  const abort = () => reject(Error("Resolution deadline exceeded."));
  signal.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([dns.lookup(hostname, { all: true }), promise]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
function getExtraAllowedHosts(envKey: string): string[] {
  const raw = process.env[envKey] || "";
  return raw
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedHost(
  hostname: string,
  suffixes: string[],
  extraHosts: string[],
): boolean {
  const host = hostname.toLowerCase();
  if (extraHosts.includes(host)) return true;
  return suffixes.some((suffix) =>
    suffix.startsWith(".")
      ? host.endsWith(suffix) && host.length > suffix.length
      : host === suffix,
  );
}

export interface ValidatedOutboundUrl {
  url: URL;
  resolvedIps: string[];
}

/**
 * Validates an outbound URL against SSRF attacks:
 * - Requires https:// protocol
 * - Rejects embedded credentials and raw IP literals
 * - Enforces hostname allow-list
 * - Resolves DNS and blocks loopback, RFC1918, link-local, and metadata IPs
 */
export async function validateOutboundUrl(
  rawUrl: string,
  kind: Destination,
  signal: AbortSignal = AbortSignal.timeout(DNS_TIMEOUT),
): Promise<ValidatedOutboundUrl> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("URL is malformed.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Only https:// endpoints are permitted.");
  }
  if (parsed.port) throw Error("Only HTTPS port 443 is permitted.");
  if (parsed.hash || parsed.hostname.endsWith("."))
    throw Error("Ambiguous endpoint.");
  if (parsed.username || parsed.password) {
    throw new Error("Embedded URL credentials are not permitted.");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === "localhost" ||
    net.isIP(hostname) !== 0 ||
    hostname.includes(":")
  ) {
    throw new Error("Direct IP addresses and localhost are not permitted.");
  }

  if (kind === "backup") {
    const extra = getExtraAllowedHosts("MONDOIR_CM_ALLOWED_BACKUP_HOSTS");
    if (!isAllowedHost(hostname, ALLOWED_BACKUP_HOST_SUFFIXES, extra)) {
      throw new Error(
        "Off-site backup endpoint must match an approved S3/R2/B2/Wasabi/Spaces/GCS domain or MONDOIR_CM_ALLOWED_BACKUP_HOSTS.",
      );
    }
  } else {
    const expected = { manifest: "api.github.com", diagnostics: "registry.npmjs.org", vocabulary: "services.getty.edu" }[kind];
    if (hostname !== expected) throw Error("Invalid outbound service host.");
  }

  let records: { address: string }[];
  try {
    records = await resolve(
      hostname,
      AbortSignal.any([signal, AbortSignal.timeout(DNS_TIMEOUT)]),
    );
  } catch {
    throw new Error(`Could not resolve hostname "${hostname}".`);
  }

  if (!records.length || records.length > 64) {
    throw new Error(`Hostname "${hostname}" returned an invalid address set.`);
  }

  const resolvedIps = records.map((r) => r.address);
  for (const ip of resolvedIps) {
    if (isPrivateOrReservedIp(ip)) {
      throw new Error(
        `Resolved address for "${hostname}" is in a blocked private or link-local range.`,
      );
    }
  }

  return { url: parsed, resolvedIps };
}
