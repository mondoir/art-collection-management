import { crc32 } from "node:zlib";
export const limits = {
  display: { bytes: 5 * 1024 * 1024, edge: 1600 },
  thumb: { bytes: 512 * 1024, edge: 400 },
};
export type Variant = keyof typeof limits;
export class InvalidDerivative extends Error {
  readonly code = "INVALID_BINARY_SIGNATURE";
  readonly statusCode = 400;
  constructor(message = "The file is not a complete JPEG, PNG or WebP image of the type given.") {
    super(message);
  }
}
const TOO_LARGE = "The image is larger than the size limit.";
function required(value: unknown, message?: string): asserts value {
  if (!value) throw new InvalidDerivative(message);
}
export function decodePayload(raw: string, variant: Variant) {
  const text = raw.replace(/^data:image\/[a-z+]+;base64,/, "");
  const unreadable = "The image data is not valid base64.";
  required(text.length <= 4 * Math.ceil(limits[variant].bytes / 3), TOO_LARGE);
  required(text.length > 0 && text.length % 4 === 0 && !/[^a-zA-Z0-9+/=]/.test(text), unreadable);
  const size =
    (text.length / 4) * 3 -
    (text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0);
  required(size <= limits[variant].bytes, TOO_LARGE);
  const result = Buffer.from(text, "base64");
  required(result.length === size && result.toString("base64") === text, unreadable);
  return result;
}
function png(b: Buffer) {
  required(
    b.length >= 45 &&
      b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")),
  );
  let data = false;
  for (let i = 8; i + 12 <= b.length;) {
    const end = i + 8 + b.readUInt32BE(i);
    const kind = b.toString("latin1", i + 4, i + 8);
    required(
      end + 4 <= b.length &&
        crc32(b.subarray(i + 4, end)) === b.readUInt32BE(end),
    );
    if (i === 8) required(kind === "IHDR" && end === 29);
    else required(kind !== "IHDR" && kind !== "acTL");
    if (kind === "IDAT") data = true;
    if (kind === "IEND") {
      required(data && end + 4 === b.length && end === i + 8);
      return [b.readUInt32BE(16), b.readUInt32BE(20)] as const;
    }
    i = end + 4;
  }
  throw new InvalidDerivative();
}
function jpeg(b: Buffer) {
  required(
    b.readUInt16BE(0) === 0xffd8 && b.readUInt16BE(b.length - 2) === 0xffd9,
  );
  let dims: readonly [number, number] | undefined;
  for (let i = 2; i + 4 <= b.length;) {
    required(b[i++] === 255);
    while (b[i] === 255) i++;
    required(i + 3 <= b.length);
    const marker = b[i++]!;
    const n = b.readUInt16BE(i);
    required(n >= 2 && i + n <= b.length);
    if (marker === 0xda) {
      required(dims);
      return dims;
    }
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      required(!dims && [0xc0, 0xc1, 0xc2].includes(marker) && n >= 8);
      dims = [b.readUInt16BE(i + 5), b.readUInt16BE(i + 3)];
    }
    i += n;
  }
  throw new InvalidDerivative();
}
function webp(b: Buffer) {
  required(
    b.toString("latin1", 0, 4) === "RIFF" &&
      b.readUInt32LE(4) + 8 === b.length &&
      b.toString("latin1", 8, 12) === "WEBP",
  );
  let dims: readonly [number, number] | undefined,
    canvas: readonly [number, number] | undefined;
  for (let i = 12; i < b.length;) {
    required(i + 8 <= b.length);
    const tag = b.toString("latin1", i, i + 4),
      len = b.readUInt32LE(i + 4);
    i += 8;
    required(
      i + len + (len % 2) <= b.length && tag !== "ANIM" && tag !== "ANMF",
    );
    if (tag === "VP8X") {
      required(i === 20 && len === 10 && !(b[i]! & 2));
      canvas = [1 + b.readUIntLE(i + 4, 3), 1 + b.readUIntLE(i + 7, 3)];
    }
    if (tag === "VP8 ") {
      required(!dims && len >= 10 && b.readUIntBE(i + 3, 3) === 0x9d012a);
      dims = [b.readUInt16LE(i + 6) & 16383, b.readUInt16LE(i + 8) & 16383];
    }
    if (tag === "VP8L") {
      required(!dims && len >= 5 && b[i] === 47);
      const bits = b.readUInt32LE(i + 1);
      dims = [(bits & 16383) + 1, ((bits >>> 14) & 16383) + 1];
    }
    i += len + (len % 2);
  }
  required(
    dims && (!canvas || (canvas[0] === dims[0] && canvas[1] === dims[1])),
  );
  return dims;
}
export function inspectImage(
  b: Buffer,
  mime: string,
  variant: Variant,
  expected?: { width: number; height: number },
) {
  const { bytes, edge } = limits[variant];
  required(b.length <= bytes, TOO_LARGE);
  required(b.length >= 16);
  const read =
    mime === "image/jpeg"
      ? jpeg
      : mime === "image/png"
        ? png
        : mime === "image/webp"
          ? webp
          : null;
  required(read);
  const [w, h] = read(b);
  required(w > 0 && h > 0);
  required(w <= edge && h <= edge, `The image is wider or taller than the limit of ${edge} pixels.`);
  if (expected) required(expected.width === w && expected.height === h, "The stated width and height do not match the image.");
}
