// Used by the release workflow. Asks the release signing service for the
// signatures, proving who asks with GitHub's short-lived token. No key is here.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const { TAG, RELEASE_SIGNER_URL, ACTIONS_ID_TOKEN_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN } = process.env;
if (!TAG || !RELEASE_SIGNER_URL || !ACTIONS_ID_TOKEN_REQUEST_URL || !ACTIONS_ID_TOKEN_REQUEST_TOKEN)
  throw Error("Run this from the release workflow, with id-token permission.");

async function json(url, options) {
  const response = await fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(30_000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(`Signing was refused (${response.status}): ${body.error ?? "no reason given"}`);
  return body;
}

const address = new URL(ACTIONS_ID_TOKEN_REQUEST_URL);
address.searchParams.set("audience", "mondoir-release-signer");
const { value: token } = await json(address, { headers: { Authorization: `Bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } });

const digest = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const names = [
  `${TAG}.tar.gz`,
  `${TAG}-release.tar.gz`,
  "sbom.cdx.json",
  ...(existsSync("images.json") ? ["images.json"] : []),
  ...["linux-amd64", "linux-arm64", "darwin-amd64", "darwin-arm64"].map((target) => `mondoir-v7-${target}`),
];
const signed = await json(new URL("/sign", RELEASE_SIGNER_URL), {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    manifest: readFileSync("release.json").toString("base64"),
    files: Object.fromEntries(names.map((name) => [name, digest(name)])),
  }),
});
const output = (file, bytes) => writeFileSync(file, bytes, { flag: "wx" });
output("release.sig", Buffer.from(signed.releaseSig, "base64"));
output("SHA256SUMS", signed.sums);
output("SHA256SUMS.sig", Buffer.from(signed.sumsSig, "base64"));
console.log("Signed by the release signing service.");
