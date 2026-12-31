// The release notes gate and generator.
//   node scripts/release-notes.mjs check            fails unless VERSION has a valid entry and every copy matches
//   node scripts/release-notes.mjs write            rewrites CHANGELOG.md and the README summary
//   node scripts/release-notes.mjs github <version> prints the text of the GitHub release
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { changelogMarkdown, readmeBlock, readReleases, releaseMarkdown, README_END, README_START } from "../lib/release-notes.mjs";

const root = path.resolve(import.meta.dirname, "..");
// The private repository keeps the published documents in a folder of their own.
const docs = existsSync(path.join(root, "public-repo-docs")) ? path.join(root, "public-repo-docs") : root;
const read = (file) => readFileSync(file, "utf8");
const fail = (why) => {
  console.error(why);
  process.exit(1);
};

const releases = readReleases(JSON.parse(read(path.join(root, "lib/release-notes.json"))));
const version = read(path.join(root, "VERSION")).trim();
const changelog = path.join(docs, "CHANGELOG.md");
const readme = path.join(docs, "README.md");

function summarised() {
  const text = read(readme);
  const [from, to] = [text.indexOf(README_START), text.indexOf(README_END)];
  if (from < 0 || to < from) fail("README.md has no release notes markers.");
  return text.slice(0, from) + readmeBlock(releases) + text.slice(to + README_END.length);
}

const [command, argument] = process.argv.slice(2);
if (command === "github") {
  const release = releases.find((r) => r.version === argument) ?? fail(`No release notes for ${argument}.`);
  process.stdout.write(releaseMarkdown(release) + "\n");
} else if (command === "write") {
  writeFileSync(changelog, changelogMarkdown(releases));
  writeFileSync(readme, summarised());
} else if (command === "check") {
  if (releases[0].version !== version) fail(`lib/release-notes.json must have its newest entry for version ${version}; it is ${releases[0].version}.`);
  if (read(changelog) !== changelogMarkdown(releases)) fail("CHANGELOG.md is out of step: run node scripts/release-notes.mjs write");
  if (read(readme) !== summarised()) fail("The README summary is out of step: run node scripts/release-notes.mjs write");
  console.log(`Release notes for ${version} are complete and in step.`);
} else fail("Use: check, write, or github <version>.");
