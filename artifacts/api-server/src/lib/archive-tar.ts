/**
 * The part of the tar format (POSIX ustar and pax) that a backup uses: plain
 * files, one after another, in their original form. Any archive program can
 * open an unencrypted backup without this application.
 */
export const RECORD = 512;
const NAME = 100;
const OCTAL_LIMIT = 8 ** 11;
/** Names are short. This only bounds what a foreign file can ask for. */
const EXTENDED_LIMIT = RECORD;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export const padding = (size: number) => (RECORD - (size % RECORD)) % RECORD;
export const END = Buffer.alloc(2 * RECORD);

function sum(block: Buffer) {
  let total = 0;
  for (let i = 0; i < RECORD; i++) total += i >= 148 && i < 156 ? 32 : block[i]!;
  return total;
}
function record(name: string, size: number, type: "0" | "x") {
  const block = Buffer.alloc(RECORD);
  const octal = (value: number, at: number, width: number) =>
    block.write(value.toString(8).padStart(width - 1, "0"), at, "latin1");
  block.write(name, 0, NAME, "latin1");
  octal(0o600, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(0, 136, 12);
  block.write(type, 156, "latin1");
  block.write("ustar\u000000", 257, "latin1");
  block.write(sum(block).toString(8).padStart(6, "0") + "\0 ", 148, "latin1");
  return block;
}
function attribute(key: string, value: string) {
  const body = ` ${key}=${value}\n`;
  let size = Buffer.byteLength(body);
  while (String(size).length + Buffer.byteLength(body) !== size)
    size = String(size).length + Buffer.byteLength(body);
  return size + body;
}
/** Everything that goes before the bytes of one file. */
export function entryHeader(name: string, size: number) {
  const plain = /^[\x20-\x7e]*$/.test(name) && name.length <= NAME;
  if (plain && size < OCTAL_LIMIT) return record(name, size, "0");
  const body = Buffer.from(
    attribute("path", name) + (size < OCTAL_LIMIT ? "" : attribute("size", String(size))),
  );
  return Buffer.concat([
    record("extended", body.length, "x"),
    body,
    Buffer.alloc(padding(body.length)),
    record("file", size < OCTAL_LIMIT ? size : 0, "0"),
  ]);
}
export interface TarEntry {
  name: string;
  size: number;
}
export const isTar = (head: Buffer) =>
  head.length >= RECORD && head.toString("latin1", 257, 262) === "ustar";
const damaged = () => Error("The backup file is damaged or was not made by this application.");

/** Reads forward only. The caller takes the bytes of every entry it is given. */
export class TarReader {
  private readonly input: AsyncIterator<Buffer>;
  private held: Buffer = Buffer.alloc(0);
  at = 0;
  constructor(source: AsyncIterable<Buffer>) {
    this.input = source[Symbol.asyncIterator]();
  }
  /** Exactly so many bytes, in the pieces in which they arrive. */
  async *take(size: number): AsyncGenerator<Buffer> {
    while (size) {
      if (!this.held.length) {
        const next = await this.input.next();
        if (next.done) throw Error("Archive truncated.");
        this.held = next.value;
        continue;
      }
      const piece = this.held.subarray(0, size);
      this.held = this.held.subarray(piece.length);
      this.at += piece.length;
      size -= piece.length;
      yield piece;
    }
  }
  private async exactly(size: number) {
    const parts: Buffer[] = [];
    for await (const part of this.take(size)) parts.push(part);
    return Buffer.concat(parts);
  }
  async skip(size: number) {
    for await (const _ of this.take(size));
  }
  async zeros(size: number) {
    for await (const part of this.take(size)) if (part.some(Boolean)) throw damaged();
  }
  async next(): Promise<TarEntry | null> {
    const extended = new Map<string, string>();
    for (;;) {
      const block = await this.exactly(RECORD);
      if (block.every((byte) => !byte)) {
        if (extended.size) throw damaged();
        await this.finish();
        return null;
      }
      const text = (at: number, size: number) =>
        block.toString("latin1", at, at + size).replace(/[\0 ]+$/, "");
      const number = (at: number, size: number) => {
        const value = text(at, size);
        if (!/^[0-7]+$/.test(value)) throw damaged();
        return parseInt(value, 8);
      };
      if (!isTar(block) || number(148, 8) !== sum(block) || text(345, 155)) throw damaged();
      const type = text(156, 1);
      const size = number(124, 12);
      if (type === "x") {
        if (extended.size || size > EXTENDED_LIMIT) throw damaged();
        const body = await this.exactly(size);
        await this.zeros(padding(size));
        for (let from = 0; from < body.length; ) {
          const space = body.indexOf(32, from);
          if (space < 0) throw damaged();
          const decimal = body.toString('latin1', from, space);
          if (!/^[1-9][0-9]*$/.test(decimal)) throw damaged();
          const length = Number(decimal);
          const line = body.subarray(space + 1, from + length);
          const equals = line.indexOf(61);
          if (from + length > body.length || equals < 1 || line.at(-1) !== 10)
            throw damaged();
          const key = line.toString('latin1', 0, equals);
          const value = utf8.decode(line.subarray(equals + 1, -1));
          if (extended.has(key) || !value || (key !== 'path' && key !== 'size')) throw damaged();
          if (key === 'size' && !/^[1-9][0-9]*$/.test(value)) throw damaged();
          extended.set(key, value);
          from += length;
        }
        if (!extended.size) throw damaged();
        continue;
      }
      if (type !== "0") throw damaged();
      const actual = extended.has("size") ? Number(extended.get("size")) : size;
      if (!Number.isSafeInteger(actual) || actual < 0) throw damaged();
      const raw = block.toString('latin1', 0, NAME).replace(/\0+$/, '');
      if (!/^[\x20-\x7e]+$/.test(raw)) throw damaged();
      return { name: extended.get('path') ?? raw, size: actual };
    }
  }
  /** After the end mark there may be padding, and nothing else. */
  private async finish() {
    await this.zeros(RECORD);
    for (;;) {
      if (this.held.some((byte) => byte)) throw damaged();
      const next = await this.input.next();
      if (next.done) return;
      this.held = next.value;
    }
  }
}
