// Reads a backup without the application, from the description of the format in
// OPERATOR-RECOVERY.md, and writes the form of versions up to 1.0.78: one
// document with every file as text. The drills change that document by hand.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

const keyFrom = (passphrase, salt) => scryptSync(passphrase, salt, 32);
const BLOCK = 256 * 1024;
const TAG = 16;

export function openBlocks(file, passphrase) {
  if (file.length < 32 + TAG) throw Error("Archive truncated.");
  const head = file.subarray(0, 32);
  const key = keyFrom(passphrase, head.subarray(9, 25));
  const out = [];
  for (let at = 32, i = 0; at < file.length; at += BLOCK + TAG, i++) {
    const block = file.subarray(at, at + BLOCK + TAG);
    const nonce = Buffer.alloc(12);
    head.copy(nonce, 0, 25);
    nonce.writeUInt32BE(i, 7);
    nonce[11] = at + BLOCK + TAG >= file.length ? 1 : 0;
    const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG });
    decipher.setAAD(head);
    decipher.setAuthTag(block.subarray(-TAG));
    out.push(decipher.update(block.subarray(0, -TAG)), decipher.final());
  }
  return Buffer.concat(out);
}
function untar(tar) {
  const files = new Map();
  for (let at = 0, path; tar[at]; ) {
    const text = (from, size) => tar.toString("latin1", at + from, at + from + size).replace(/[\0 ]+$/, "");
    const [name, size, type] = [text(0, 100), parseInt(text(124, 12), 8), text(156, 1)];
    const body = tar.subarray(at + 512, at + 512 + size);
    if (type === "x") path = /\d+ path=(.*)\n/.exec(body.toString())?.[1];
    else {
      files.set(path ?? name, body);
      path = undefined;
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
export function textForm(file, passphrase) {
  const files = untar(file.subarray(0, 9).toString("latin1") === "ATHARENC2" ? openBlocks(file, passphrase) : file);
  const archive = JSON.parse(gunzipSync(files.get("collection.json.gz")));
  archive.format = "athar-backup-v1";
  archive.files = { media: {}, documents: {}, manifest: archive.files?.manifest ?? {} };
  for (const [name, body] of files) {
    const [kind, base] = name.split("/");
    if (base) archive.files[kind][base] = body.toString("base64");
  }
  return archive;
}
/** Magic (9), salt (16), nonce (12), tag (16), then AES-256-GCM of the gzip. */
export function sealText(archive, passphrase) {
  const [salt, nonce] = [randomBytes(16), randomBytes(12)];
  const cipher = createCipheriv("aes-256-gcm", keyFrom(passphrase, salt), nonce);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(archive))), cipher.final()]);
  return Buffer.concat([Buffer.from("ATHARENC1"), salt, nonce, cipher.getAuthTag(), body]);
}
