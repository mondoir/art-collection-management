// Photographs carry where and when they were taken, and on which device. None of
// that belongs in a stored copy that every signed-in person can download.
// Input has already passed inspectImage.
import { crc32 } from "node:zlib";

/** An EXIF block that keeps only the turn a viewer must apply. */
function orientationOnly(turn: number) {
  const body = Buffer.from("457869660000" + "4d4d002a00000008" + "0001" + "011200030000000100000000" + "00000000", "hex");
  body.writeUInt16BE(turn, 24);
  const head = Buffer.from([0xff, 0xe1, 0, body.length + 2]);
  return Buffer.concat([head, body]);
}

function orientationIn(segment: Buffer) {
  if (segment.toString("latin1", 4, 10) !== "Exif\0\0") return 1;
  const tiff = segment.subarray(10);
  const little = tiff.toString("latin1", 0, 2) === "II";
  const short = (at: number) => (at + 2 > tiff.length ? 0 : little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  if (tiff.length < 8) return 1;
  const directory = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  for (let i = 0; i < short(directory); i++) {
    const entry = directory + 2 + i * 12;
    if (short(entry) === 0x0112) return short(entry + 8);
  }
  return 1;
}

function jpeg(b: Buffer) {
  const kept: Buffer[] = [b.subarray(0, 2)];
  let turn = 1;
  let i = 2;
  while (i + 4 <= b.length) {
    const start = i++;
    while (b[i] === 0xff) i++;
    const marker = b[i++]!;
    if (marker === 0xda) { i = start; break; }
    const end = i + b.readUInt16BE(i);
    // APP1 holds EXIF and XMP, APP13 holds IPTC, FE is a free comment.
    if (marker === 0xe1) { const found = orientationIn(b.subarray(i - 2, end)); if (found >= 2 && found <= 8) turn = found; }
    else if (marker !== 0xed && marker !== 0xfe) kept.push(b.subarray(start, end));
    i = end;
  }
  if (turn !== 1) kept.splice(1, 0, orientationOnly(turn));
  return Buffer.concat([...kept, b.subarray(i)]);
}

function png(b: Buffer) {
  const kept: Buffer[] = [b.subarray(0, 8)];
  for (let i = 8; i + 12 <= b.length;) {
    const end = i + 12 + b.readUInt32BE(i);
    if (!["tEXt", "zTXt", "iTXt", "eXIf", "tIME"].includes(b.toString("latin1", i + 4, i + 8))) kept.push(b.subarray(i, end));
    i = end;
  }
  return Buffer.concat(kept);
}

function webp(b: Buffer) {
  const kept: Buffer[] = [Buffer.from(b.subarray(0, 12))];
  for (let i = 12; i + 8 <= b.length;) {
    const size = b.readUInt32LE(i + 4);
    const end = i + 8 + size + (size % 2);
    const kind = b.toString("latin1", i, i + 4);
    if (kind !== "EXIF" && kind !== "XMP ") {
      const chunk = Buffer.from(b.subarray(i, end));
      if (kind === "VP8X") chunk[8] = chunk[8]! & ~0x0c;
      kept.push(chunk);
    }
    i = end;
  }
  const out = Buffer.concat(kept);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

export function stripImageMetadata(bytes: Buffer, mimeType: string) {
  if (mimeType === "image/jpeg") return jpeg(bytes);
  if (mimeType === "image/png") return png(bytes);
  return webp(bytes);
}
