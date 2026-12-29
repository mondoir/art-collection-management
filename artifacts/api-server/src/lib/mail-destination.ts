// Where a mail server entered in the application may be. A server named in the
// environment is the operator's own choice and is not restricted here.
import dns from "node:dns/promises";
import net from "node:net";
import { isPrivateOrReservedIp } from "./ssrf";

/** "host:port" pairs the operator allows although they are private. */
export const privateRelays = (env: NodeJS.ProcessEnv = process.env) =>
  new Set((env["MONDOIR_CM_SMTP_PRIVATE_RELAYS"] ?? "").split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean));

/** Resolve once and connect to that address, so a later DNS answer cannot redirect the password. */
export async function mailDestination(host: string, port: number): Promise<{ address: string; servername?: string }> {
  const relay = privateRelays().has(`${host}:${port}`);
  const servername = net.isIP(host) ? undefined : host;
  let timer!: NodeJS.Timeout;
  const records = await Promise.race([
    dns.lookup(host, { all: true }),
    new Promise<never>((_, reject) => (timer = setTimeout(() => reject(Object.assign(new Error("DNS"), { code: "EDNS" })), 4_000))),
  ]).finally(() => clearTimeout(timer));
  if (!records.length || (!relay && records.some((record) => isPrivateOrReservedIp(record.address))))
    throw Object.assign(new Error("Blocked address"), { code: "EBLOCKED" });
  return { address: records[0]!.address, servername };
}
