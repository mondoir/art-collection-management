/**
 * SHA-256 over data that arrives in pieces. The browser's own digest needs all
 * of it in memory at once, and does not exist on an address without HTTPS.
 */
const K = new Uint32Array(64);
const START = new Uint32Array(8);
for (let n = 2, i = 0; i < 64; n++) {
  let prime = true;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
  if (!prime) continue;
  // The first 32 bits of the fractional part of the root.
  const fraction = (root: number) => (root - Math.floor(root)) * 2 ** 32;
  if (i < 8) START[i] = fraction(Math.sqrt(n));
  K[i++] = fraction(Math.cbrt(n));
}
const turn = (x: number, by: number) => (x >>> by) | (x << (32 - by));

export function sha256() {
  const state = START.slice();
  const block = new Uint8Array(64);
  const view = new DataView(block.buffer);
  const w = new Uint32Array(64);
  let used = 0;
  let length = 0;
  function compress() {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      w[i] =
        w[i - 16]! +
        (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) +
        w[i - 7]! +
        (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10));
    }
    let [a, b, c, d, e, f, g, h] = state as unknown as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    for (let i = 0; i < 64; i++) {
      const s =
        (h +
          (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) +
          ((e & f) ^ (~e & g)) +
          K[i]! +
          w[i]!) |
        0;
      const t =
        ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) +
          ((a & b) ^ (a & c) ^ (b & c))) |
        0;
      h = g;
      g = f;
      f = e;
      e = (d + s) | 0;
      d = c;
      c = b;
      b = a;
      a = (s + t) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => (state[i]! += v));
  }
  return {
    update(bytes: Uint8Array) {
      length += bytes.length;
      for (let at = 0; at < bytes.length;) {
        const part = bytes.subarray(at, at + 64 - used);
        block.set(part, used);
        used += part.length;
        at += part.length;
        if (used === 64) {
          compress();
          used = 0;
        }
      }
    },
    /** Lower-case hexadecimal. Ends the calculation. */
    hex() {
      block.fill(0, used);
      block[used] = 0x80;
      if (used >= 56) {
        compress();
        block.fill(0);
      }
      view.setUint32(56, Math.floor((length * 8) / 2 ** 32));
      view.setUint32(60, (length * 8) >>> 0);
      compress();
      return [...state].map((v) => v.toString(16).padStart(8, "0")).join("");
    },
  };
}
