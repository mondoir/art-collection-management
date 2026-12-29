// ROADMAP.md is written from roadmap.json, which the website also reads.
// Usage: node scripts/render-roadmap.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";

const file = (name) => new URL(`../${name}`, import.meta.url);
const { reviewed, notice, stages } = JSON.parse(readFileSync(file("roadmap.json"), "utf8"));
const text = [
  "# Roadmap",
  "",
  "<!-- Written from roadmap.json. Change that file, then run node scripts/render-roadmap.mjs. -->",
  "",
  `Reviewed ${reviewed}. ${notice}`,
  ...stages.flatMap((stage) => ["", `## ${stage.title}`, "", stage.summary, "", ...stage.items.map((item) => `- ${item}`)]),
  "",
  "Suggest a change in an issue. See [governance](GOVERNANCE.md#issues-and-discussions). The project website carries the same list.",
  "",
].join("\n");
if (process.argv[2] !== "--check") writeFileSync(file("ROADMAP.md"), text);
else if (readFileSync(file("ROADMAP.md"), "utf8") !== text) {
  console.error("ROADMAP.md differs from roadmap.json. Run node scripts/render-roadmap.mjs.");
  process.exit(1);
}
