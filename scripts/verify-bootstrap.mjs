// Run from an independently authenticated, reviewed source tree, never the download.
import { createHash, createPublicKey, verify } from "node:crypto";
import { strict as assert } from "node:assert";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { releaseRepository } from "../lib/release-identity.mjs";
const hex = /^[a-f0-9]{64}$/;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const maxAsset = 128 * 1024 * 1024;
function read(file, limit = maxAsset) {
  const stat = lstatSync(file);
  assert(
    stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= limit,
    `Invalid file: ${file}`,
  );
  return readFileSync(file);
}
export function verifyBootstrap(key, fingerprint, commit, version) {
  assert.match(key, hex);
  assert.match(fingerprint, hex);
  assert.match(commit, /^[a-f0-9]{40}$/);
  assert.match(version, /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/);
  const [major, minor, patch] = version.split(".").map(Number);
  assert(
    major > 1 || (major === 1 && (minor > 0 || patch >= 80)),
    "Not a canonical migration target",
  );
  const raw = Buffer.from(key, "hex");
  assert.equal(digest(raw), fingerprint, "Owner fingerprint mismatch");
  const publicKey = createPublicKey({
    format: "jwk",
    key: { kty: "OKP", crv: "Ed25519", x: raw.toString("base64url") },
  });
  const manifest = read("release.json", 4096),
    sums = read("SHA256SUMS", 4096);
  assert(
    verify(null, manifest, publicKey, read("release.sig", 64)),
    "Invalid manifest signature",
  );
  assert(
    verify(null, sums, publicKey, read("SHA256SUMS.sig", 64)),
    "Invalid checksum signature",
  );
  const tag = `v${version}`,
    archive = tag + "-release.tar.gz";
  const required = [
    tag + ".tar.gz",
    archive,
    "release.json",
    "release.sig",
    "sbom.cdx.json",
    ...(existsSync("images.json") ? ["images.json"] : []),
    ...["linux", "darwin"].flatMap((os) =>
      ["amd64", "arm64"].map((arch) => `mondoir-v7-${os}-${arch}`),
    ),
  ];
  const hashes = new Map(required.map((file) => [file, digest(read(file))]));
  const exact = required
    .map((file) => `${hashes.get(file)}  ${file}\n`)
    .join("");
  assert(sums.equals(Buffer.from(exact)), "Incomplete or changed release");
  const { expires } = JSON.parse(manifest);
  assert.match(String(expires), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, "Release carries no expiry");
  assert(Date.parse(expires) > Date.now(), "Signed release information has expired");
  const expected = {
    protocol: 7,
    repo: releaseRepository,
    version,
    tag,
    commit,
    sha256: hashes.get(archive),
    expires,
  };
  assert(
    manifest.equals(Buffer.from(JSON.stringify(expected))),
    "Release does not match reviewed source",
  );
  const sbom = JSON.parse(read("sbom.cdx.json", 16 * 1024 * 1024));
  assert(
    sbom.bomFormat === "CycloneDX" &&
      Array.isArray(sbom.components) &&
      sbom.components.length,
    "Missing inventory",
  );
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(
    process.argv.length,
    6,
    "Expected raw public key hex, SHA256 fingerprint, commit and version",
  );
  verifyBootstrap(...process.argv.slice(2));
  console.log(
    "Verified signed assets against owner fingerprint and reviewed commit. Compare source before running.",
  );
}
