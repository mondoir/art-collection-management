// Gathers the licence and notice texts of every installed package for the image.
// Over-inclusive on purpose: build tools are listed as well as shipped code.
// Usage: node collect-licences.mjs <project root> <output directory>
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [root, out] = process.argv.slice(2);
const store = join(root, "node_modules/.pnpm");
const supplied = { "drizzle-orm": "drizzle", "drizzle-zod": "drizzle", "cookie-signature": "cookie-signature", pgpass: "pgpass", "pg-types": "pg-types", wouter: "wouter" };
const missing = new Set();
const seen = new Set();
mkdirSync(out, { recursive: true });

function packages(modules) {
  if (!existsSync(modules)) return [];
  return readdirSync(modules)
    .filter((name) => !name.startsWith("."))
    .flatMap((name) => (name.startsWith("@") ? readdirSync(join(modules, name)).map((n) => `${name}/${n}`) : [name]));
}

for (const entry of readdirSync(store)) {
  for (const name of packages(join(store, entry, "node_modules"))) {
    const dir = join(store, entry, "node_modules", name);
    if (!existsSync(join(dir, "package.json"))) continue;
    const { version, license } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const id = `${name}@${version}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const texts = readdirSync(dir).filter((file) => /^(licen[cs]e|notice|copying)/i.test(file));
    const upstream = supplied[name] && join(root, "licences/upstream", `${supplied[name]}.txt`);
    if (!texts.length && !upstream) {
      missing.add(`${id}: declares ${typeof license === "string" ? license : "no licence"}, no text packaged`);
      continue;
    }
    const target = join(out, id.replaceAll("/", "__"));
    mkdirSync(target, { recursive: true });
    for (const file of texts) cpSync(join(dir, file), join(target, file), { recursive: true, dereference: true });
    if (!texts.length) cpSync(upstream, join(target, "LICENSE-upstream.txt"));
  }
}
if (!seen.size) throw new Error("No installed package was found, so no notice was collected.");
writeFileSync(join(out, "MISSING.txt"), [...missing].sort().join("\n") + "\n");
console.log(`${seen.size} packages, ${missing.size} without a packaged or supplied text`);
