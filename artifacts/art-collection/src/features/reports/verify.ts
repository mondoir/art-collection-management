import { sha256 } from "../../lib/sha256.ts";

export type ReportFault = "interrupted" | "damaged" | "tooLong" | "unavailable";
/** Why a report was not handed over. */
export class ReportError extends Error {
  readonly fault: ReportFault;
  constructor(fault: ReportFault) {
    super(`Report ${fault}`);
    this.fault = fault;
  }
}
const damaged = () => new ReportError("damaged");
const NEWLINE = 10;
const MAX_LINE = 16 * 1024 * 1024;

type Json = Record<string, unknown>;
function parse(line: Uint8Array): Json {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(line));
  } catch {
    throw damaged();
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw damaged();
  return value as Json;
}
/** Whole lines, each with its newline. A last line without one is an interruption. */
async function* linesOf(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  let held: Uint8Array[] = [];
  let size = 0;
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      let from = 0;
      for (let at; (at = value.indexOf(NEWLINE, from)) >= 0; from = at + 1) {
        const tail = value.subarray(from, at + 1);
        if (!held.length) yield tail;
        else {
          const line = new Uint8Array(size + tail.length);
          let offset = 0;
          for (const part of [...held, tail]) {
            line.set(part, offset);
            offset += part.length;
          }
          held = [];
          size = 0;
          yield line;
        }
      }
      if (from < value.length) {
        held.push(value.subarray(from));
        size += value.length - from;
        if (size > MAX_LINE) throw damaged();
      }
    }
    ended = true;
    if (held.length) throw new ReportError("interrupted");
  } finally {
    // A refused or cancelled report must also stop the server.
    if (!ended) await reader.cancel().catch(() => undefined);
  }
}
const count = (v: unknown): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 0;

export interface Expected {
  report: string;
  /** When the request named one, the reply must cover the same one. */
  scope?: string;
}
/**
 * Read an official report a record at a time. Returns only when the reply was
 * the right report, whole, with exactly the bytes the server hashed. Whatever
 * the caller makes of the records before that is provisional.
 */
export async function verifyReport(
  body: ReadableStream<Uint8Array>,
  expected: Expected,
  each: (record: Json) => void,
  begin?: (total: number) => void,
) {
  const hash = sha256();
  const seen = new Set<number>();
  let total: number | undefined;
  let ending: Json | undefined;
  for await (const line of linesOf(body)) {
    if (ending) throw damaged();
    const value = parse(line);
    if (total === undefined) {
      if (
        value.schema !== "mondoir-report-v1" ||
        value.report !== expected.report ||
        (expected.scope !== undefined && value.scope !== expected.scope) ||
        typeof value.generatedAt !== "string" ||
        Number.isNaN(Date.parse(value.generatedAt)) ||
        !count(value.totalCount)
      )
        throw damaged();
      total = value.totalCount;
      begin?.(total);
    } else if (value.id === undefined) {
      if (
        value.complete !== true ||
        !count(value.count) ||
        typeof value.sha256 !== "string" ||
        Object.keys(value).length !== 3
      )
        throw damaged();
      ending = value;
    } else {
      if (!count(value.id) || seen.has(value.id) || seen.size === total)
        throw damaged();
      seen.add(value.id);
      hash.update(line);
      each(value);
    }
  }
  if (!ending) throw new ReportError("interrupted");
  if (
    seen.size !== total ||
    ending.count !== total ||
    ending.sha256 !== hash.hex()
  )
    throw damaged();
  return total;
}
