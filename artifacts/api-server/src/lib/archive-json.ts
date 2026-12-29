import type { BackupArchivePayload } from "./backup-codec";

// Archives nest at most: archive > data | files > dataset | kind > row | file.
// Everything below that depth is one bounded unit for JSON.parse/stringify.
const CONTAINER_DEPTH = 3;
const FLUSH = 256 * 1024;

/** The exact bytes of JSON.stringify(value), without one string holding them all. */
export function* jsonChunks(
  value: unknown,
  depth = CONTAINER_DEPTH,
): Generator<string> {
  let out = "";
  for (const piece of pieces(value, depth)) {
    out += piece;
    if (out.length >= FLUSH) {
      yield out;
      out = "";
    }
  }
  if (out) yield out;
}
function* pieces(value: unknown, depth: number): Generator<string> {
  if (
    !depth ||
    !value ||
    typeof value !== "object" ||
    "toJSON" in value
  ) {
    yield JSON.stringify(value);
    return;
  }
  let separator = "";
  if (Array.isArray(value)) {
    yield "[";
    for (const item of value) {
      yield separator;
      yield* pieces(item === undefined ? null : item, depth - 1);
      separator = ",";
    }
    yield "]";
    return;
  }
  yield "{";
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    yield `${separator}${JSON.stringify(key)}:`;
    yield* pieces(item, depth - 1);
    separator = ",";
  }
  yield "}";
}

const QUOTE = 34,
  ESCAPE = 92,
  COMMA = 44,
  COLON = 58,
  OPEN = 123,
  CLOSE = 125,
  START = 91,
  STOP = 93;
const space = (c: number) => c === 32 || c === 10 || c === 13 || c === 9;
const invalid = () => new SyntaxError("Invalid backup JSON.");

/**
 * Parse an archive from expanded chunks. Only the current row or file is ever
 * held as raw text. Accepts exactly the documents that JSON.parse accepts.
 */
export async function parseArchive(
  source: AsyncIterable<Buffer>,
): Promise<BackupArchivePayload> {
  const input = source[Symbol.asyncIterator]();
  let buf: Buffer = Buffer.alloc(0);
  let at = 0;
  // Grow geometrically so that one large file is not copied once per chunk.
  async function more() {
    const parts = [buf.subarray(at)];
    let size = parts[0]!.length;
    const wanted = Math.max(1, size * 2);
    while (size < wanted) {
      const next = await input.next();
      if (next.done) break;
      parts.push(next.value);
      size += next.value.length;
    }
    if (size === buf.length - at) return false;
    buf = Buffer.concat(parts, size);
    at = 0;
    return true;
  }
  async function peek() {
    for (;;) {
      while (at < buf.length && space(buf[at]!)) at++;
      if (at < buf.length) return buf[at]!;
      if (!(await more())) throw invalid();
    }
  }
  async function expect(code: number) {
    if ((await peek()) !== code) throw invalid();
    at++;
  }
  async function leaf(): Promise<unknown> {
    const first = await peek();
    let length = 0;
    if (first === QUOTE) {
      let from = 1;
      for (;;) {
        const end = buf.indexOf(QUOTE, at + from);
        if (end < 0) {
          from = buf.length - at;
          if (!(await more())) throw invalid();
          continue;
        }
        let slashes = 0;
        while (buf[end - 1 - slashes] === ESCAPE) slashes++;
        from = end - at + 1;
        if (slashes % 2 === 0) break;
      }
      length = from;
    } else if (first === OPEN || first === START) {
      let nested = 0,
        quoted = false,
        i = 0;
      do {
        while (at + i >= buf.length) if (!(await more())) throw invalid();
        const c = buf[at + i]!;
        if (quoted) {
          if (c === ESCAPE) i++;
          else if (c === QUOTE) quoted = false;
        } else if (c === QUOTE) quoted = true;
        else if (c === OPEN || c === START) nested++;
        else if (c === CLOSE || c === STOP) nested--;
        i++;
      } while (nested);
      length = i;
    } else {
      for (;;) {
        if (at + length >= buf.length && !(await more())) break;
        const c = buf[at + length]!;
        if (c === COMMA || c === CLOSE || c === STOP || space(c)) break;
        length++;
      }
    }
    const text = buf.toString("utf8", at, at + length);
    at += length;
    return JSON.parse(text);
  }
  async function value(depth: number): Promise<unknown> {
    const first = await peek();
    if (!depth || (first !== OPEN && first !== START)) return leaf();
    at++;
    if (first === START) {
      const rows: unknown[] = [];
      if ((await peek()) === STOP) {
        at++;
        return rows;
      }
      for (;;) {
        rows.push(await value(depth - 1));
        if ((await peek()) !== COMMA) break;
        at++;
      }
      await expect(STOP);
      return rows;
    }
    const result: Record<string, unknown> = {};
    if ((await peek()) === CLOSE) {
      at++;
      return result;
    }
    for (;;) {
      if ((await peek()) !== QUOTE) throw invalid();
      const key = (await leaf()) as string;
      await expect(COLON);
      const item = await value(depth - 1);
      // Assignment would interpret a key named __proto__. JSON.parse does not.
      Object.defineProperty(result, key, {
        value: item,
        enumerable: true,
        configurable: true,
        writable: true,
      });
      if ((await peek()) !== COMMA) break;
      at++;
    }
    await expect(CLOSE);
    return result;
  }
  const result = await value(CONTAINER_DEPTH);
  for (;;) {
    while (at < buf.length) if (!space(buf[at++]!)) throw invalid();
    if (!(await more())) break;
  }
  return result as BackupArchivePayload;
}
