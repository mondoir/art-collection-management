import { say } from "../../lib/i18n/phrase.ts";
/**
 * Large backups between the browser and the server. A file is sent in parts,
 * so a lost connection costs one part. Work on the server that takes long
 * answers with a line every few seconds and the result in the last line.
 */
export type Send = (path: string, init?: RequestInit) => Promise<Response>;
export type OnPercent = (percent: number) => void;
export class ConnectionLost extends Error {}
export class Refused extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const LINES = "application/x-ndjson";
const UPLOADS = "/system/backups/uploads";
const TRIES = 8;
const WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 15_000;
const percent = (done: number, total: number) =>
  total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0;

function result<T>(status: number, body: unknown): T {
  if (status >= 200 && status < 300) return body as T;
  const { error, code } = (body ?? {}) as { error?: unknown; code?: unknown };
  throw new Refused(status, typeof error === "string" ? error : say("Request failed ({status})", { status: status }), typeof code === "string" ? code : undefined);
}

export async function longCall<T>(
  send: Send,
  path: string,
  body: unknown,
  onPercent: OnPercent,
  headers: Record<string, string> = {},
): Promise<T> {
  let res: Response;
  try {
    res = await send(path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { Accept: LINES, ...headers },
    });
  } catch {
    throw new ConnectionLost();
  }
  if (!res.headers.get("content-type")?.includes(LINES) || !res.body)
    return result(res.status, await res.json().catch(() => null));
  const reader = res.body.getReader();
  const text = new TextDecoder();
  let held = "";
  let last: { status?: number; body?: unknown } | undefined;
  const take = (line: string) => {
    if (!line.trim()) return;
    const message = JSON.parse(line) as {
      status?: number;
      body?: unknown;
      progress?: { done: number; total: number };
    };
    if (message.status) last = message;
    else if (message.progress) onPercent(percent(message.progress.done, message.progress.total));
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      held += text.decode(value, { stream: !done });
      const lines = held.split("\n");
      held = lines.pop()!;
      lines.forEach(take);
      if (done) break;
    }
    take(held);
  } catch {
    throw new ConnectionLost();
  }
  if (!last?.status) throw new ConnectionLost();
  return result(last.status, last.body);
}

interface Upload {
  id: string;
  received: number;
  partLimit: number;
}
/** Send the file, or the rest of it. The answer names the upload on the server. */
export async function uploadBackup(
  send: Send,
  file: Blob,
  known: string | null,
  onPercent: OnPercent,
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<string> {
  const ask = async (path: string, init?: RequestInit) => {
    const res = await send(path, init);
    return result<Upload>(res.status, await res.json().catch(() => null));
  };
  const begin = () => ask(UPLOADS, { method: "POST", body: JSON.stringify({ size: file.size }) });
  let upload = known
    ? await ask(`${UPLOADS}/${known}`).catch((error: unknown) => {
        if (error instanceof Refused && error.status === 404) return begin();
        throw error;
      })
    : await begin();
  let failed = 0;
  while (upload.received < file.size) {
    onPercent(percent(upload.received, file.size));
    const at = upload.received;
    try {
      upload = await ask(`${UPLOADS}/${upload.id}?offset=${at}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: file.slice(at, at + upload.partLimit),
      });
      failed = 0;
    } catch (error) {
      // A refusal by the server is final, except where another try can help.
      const final =
        error instanceof Refused && error.status < 500 && ![408, 409, 429].includes(error.status);
      if (final || ++failed === TRIES) throw error;
      await wait(Math.min(LONGEST_WAIT_MS, WAIT_MS * 2 ** failed));
      // The server knows how much of the part arrived.
      const now = await ask(`${UPLOADS}/${upload.id}`).catch(() => null);
      if (now) {
        if (now.received > at) failed = 0;
        upload = now;
      }
    }
  }
  onPercent(100);
  return upload.id;
}
