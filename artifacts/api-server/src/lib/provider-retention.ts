// Strict subset of GetBucketLifecycleConfiguration. Reject unknown filters, actions,
// multiple rules, mixed content, entities and attributes rather than guessing precedence.
const LIMIT = 64 * 1024;
export async function readLifecycle(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error("Missing lifecycle response");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > LIMIT) throw Error("Lifecycle response too large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.concat(chunks),
  );
}
export function dedicatedPrefix(raw?: string | null) {
  const prefix = raw?.trim().replace(/\/+$/, "");
  if (
    !prefix ||
    prefix.length > 512 ||
    prefix
      .split("/")
      .some((part) => !/^[-_a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(part))
  )
    throw Error("A dedicated backup prefix is required.");
  return prefix + "/";
}
export function checkLifecycle(xml: string, prefix: string, days: number) {
  if (!Number.isInteger(days) || days < 1 || days > 730 || xml.length > LIMIT)
    return false;
  const source = xml
    .trim()
    .replace(/^<\?xml version="1\.0"(?: encoding="UTF-8")?\?>\s*/i, "")
    .replace(
      /^<LifecycleConfiguration xmlns="http:\/\/s3.amazonaws.com\/doc\/2006-03-01\/">/,
      "<LifecycleConfiguration>",
    );
  const stack: string[] = [];
  const nodes = new Map<string, string>();
  const tokens = /<(\/?)([A-Za-z]+)>|([^<&]+)/y;
  let pos = 0;
  while (pos < source.length) {
    const token = tokens.exec(source);
    if (!token) return false;
    pos = tokens.lastIndex;
    if (token[3] !== undefined) {
      if (!token[3].trim()) continue;
      const path = stack.join("/");
      if (!path || nodes.get(path) !== "") return false;
      nodes.set(path, token[3]);
      continue;
    }
    if (token[1]) {
      if (stack.pop() !== token[2]) return false;
      continue;
    }
    stack.push(token[2]!);
    const path = stack.join("/");
    if (stack.length > 4 || nodes.has(path)) return false;
    nodes.set(path, "");
  }
  if (stack.length) return false;
  const rule = "LifecycleConfiguration/Rule";
  const match = (key: string, value: string) =>
    nodes.get(key) === value && nodes.delete(key);
  if (
    !match("LifecycleConfiguration", "") ||
    !match(rule, "") ||
    !match(rule + "/Status", "Enabled")
  )
    return false;
  const filter = match(rule + "/Filter", "") ? "/Filter/Prefix" : "/Prefix";
  if (
    !match(rule + filter, dedicatedPrefix(prefix)) ||
    !match(rule + "/Expiration", "") ||
    !match(rule + "/Expiration/Days", String(days)) ||
    !match(rule + "/NoncurrentVersionExpiration", "") ||
    !match(rule + "/NoncurrentVersionExpiration/NoncurrentDays", String(days))
  )
    return false;
  nodes.delete(rule + "/ID");
  return nodes.size === 0;
}
