import { createHash } from "node:crypto";
import { readFileSync, lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { baseline } from "./migration-baseline";
export function loadMigrations(dir: string) {
  const names = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  if (Object.keys(baseline).some((name, i) => names[i] !== name))
    throw Error("Missing or reordered migration baseline");
  return names.map((name) => {
    const filename = join(dir, name);
    if (
      !/^\d{4}_[a-zA-Z0-9_-]+\.sql$/.test(name) ||
      !lstatSync(filename).isFile()
    )
      throw Error("Unexpected migration file");
    const bytes = readFileSync(filename);
    const digest = createHash("sha256").update(bytes).digest("hex");
    const legacy = Object.hasOwn(baseline, name);
    if (legacy && baseline[name] !== digest)
      throw Error("Baseline checksum mismatch: " + name);
    return { name, legacy, digest, contents: bytes.toString("utf8") };
  });
}
