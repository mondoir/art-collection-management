// Address rules only, with no database or request state.
import { BlockList, isIP } from "node:net";

/** Loopback, private and link-local ranges. A private address does not identify anybody. */
export const PRIVATE_RANGES = [
  "127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16",
  "::1/128", "fc00::/7", "fe80::/10",
];
const MAX_ENTRIES = 100;

/** Accept single addresses and CIDR ranges, separated by commas or new lines. */
export function parseRanges(text: string): string[] {
  const entries = text.split(/[\s,]+/).filter(Boolean);
  if (entries.length > MAX_ENTRIES) throw new RangeError(`List at most ${MAX_ENTRIES} addresses or ranges.`);
  return entries.map((entry) => {
    const [address = "", prefix, extra] = entry.split("/");
    const family = isIP(address);
    const bits = family === 4 ? 32 : 128;
    const length = prefix === undefined ? bits : /^\d{1,3}$/.test(prefix) ? Number(prefix) : -1;
    // A zero prefix admits everyone: that is the "any" mode and must be chosen as such.
    if (!family || address.includes("%") || extra !== undefined || length < 1 || length > bits)
      throw new RangeError(`"${entry}" is not an IP address or CIDR range.`);
    return `${address}/${length}`;
  });
}

export function inRanges(address: string, ranges: string[]): boolean {
  const family = isIP(address);
  if (!family) return false;
  const list = new BlockList();
  for (const range of ranges) {
    const [net, length] = range.split("/") as [string, string];
    list.addSubnet(net, Number(length), isIP(net) === 4 ? "ipv4" : "ipv6");
  }
  // BlockList matches IPv4-mapped IPv6 addresses against IPv4 rules.
  return list.check(address, family === 4 ? "ipv4" : "ipv6");
}

export interface ProxyTrust {
  /** The value handed to Express. */
  setting: false | number | string[];
  /** False when forwarded addresses can be chosen by anyone who connects. */
  dependable: boolean;
}

export function proxyTrust(env: NodeJS.ProcessEnv = process.env): ProxyTrust {
  const listed = env.MONDOIR_CM_TRUSTED_PROXIES?.trim();
  // An invalid list stops the server rather than silently trusting nothing or everything.
  if (listed) return { setting: parseRanges(listed), dependable: true };
  const hops = Number(env.TRUST_PROXY_HOPS ?? "0");
  return Number.isInteger(hops) && hops > 0 ? { setting: hops, dependable: false } : { setting: false, dependable: true };
}
