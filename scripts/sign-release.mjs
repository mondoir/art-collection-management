import {
  createHash,
  createPublicKey,
  sign,
  verify,
} from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { pathToFileURL } from "node:url";
import {
  followsEarlierReleases,
  releaseRepository as repo,
} from "../lib/release-identity.mjs";
const digest = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

/** What gets signed first. Made without any key. */
export function releaseManifest(tag, commit) {
  assert.match(tag, /^v(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/);
  assert(
    followsEarlierReleases(tag.slice(1)),
    "Version was already used by the earlier repository",
  );
  assert.match(commit, /^[0-9a-f]{40}$/);
  return Buffer.from(
    JSON.stringify({
      protocol: 7,
      repo,
      version: tag.slice(1),
      tag,
      commit,
      sha256: digest(`${tag}-release.tar.gz`),
      // Installed updaters refuse the release after this. See RELEASE-SAFETY.md.
      expires: new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 19) + "Z",
    }),
  );
}

/** Signs in one step, for rehearsals with keys made for the run. A real release is signed by the signing service. */
export function signRelease(key, publicHex, tag, commit) {
  const pub = createPublicKey(key);
  assert.equal(key.asymmetricKeyType, "ed25519");
  if (
    Buffer.from(pub.export({ format: "jwk" }).x, "base64url").toString(
      "hex",
    ) !== publicHex
  )
    throw Error("Unapproved signing key");
  const manifest = releaseManifest(tag, commit);
  const archive = `${tag}-release.tar.gz`;
  const output = (file, b) => writeFileSync(file, b, { flag: "wx" });
  function signed(name, body, sig) {
    const signature = sign(null, body, key);
    assert(verify(null, body, pub, signature));
    output(name, body);
    output(sig, signature);
  }
  const sbom = JSON.parse(readFileSync("sbom.cdx.json", "utf8"));
  assert(sbom.bomFormat === "CycloneDX" && sbom.components?.length > 0);
  signed("release.json", manifest, "release.sig");
  const files = [
    `${tag}.tar.gz`,
    archive,
    "release.json",
    "release.sig",
    "sbom.cdx.json",
    // Container digests, when images were built for this release.
    ...(existsSync("images.json") ? ["images.json"] : []),
    "mondoir-v7-linux-amd64",
    "mondoir-v7-linux-arm64",
    "mondoir-v7-darwin-amd64",
    "mondoir-v7-darwin-arm64",
  ];
  signed(
    "SHA256SUMS",
    Buffer.from(files.map((name) => `${digest(name)}  ${name}\n`).join("")),
    "SHA256SUMS.sig",
  );
}
// The release workflow makes the unsigned manifest here. It never sees a private key.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { TAG, COMMIT } = process.env;
  writeFileSync("release.json", releaseManifest(TAG ?? "", COMMIT ?? ""), { flag: "wx" });
}
