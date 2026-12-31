import https from "node:https";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { validateOutboundUrl, type Destination } from "./ssrf";
const budgets = {
  backup: 65536,
  manifest: 1024 * 1024,
  diagnostics: 512 * 1024,
  vocabulary: 512 * 1024,
};
const maxDuration = 30000;
const maxUpload = 10 * 60000;
export interface PinnedInit {
  method?: string;
  headers?: ConstructorParameters<typeof Headers>[0];
  signal?: AbortSignal | null;
  /** Streamed uploads declare their exact size. */
  body?: Uint8Array | AsyncIterable<Uint8Array>;
  size?: number;
  /** Total milliseconds for an upload of the declared size. */
  allowance?: number;
}
function requestFor(kind: Destination) {
  return async (input: string, init: PinnedInit = {}): Promise<Response> => {
    if (typeof input !== "string") throw Error("Expected an explicit URL.");
    const deadline = AbortSignal.timeout(
      init.body ? Math.min(maxUpload, init.allowance ?? maxDuration) : maxDuration,
    );
    const signal = init.signal
      ? AbortSignal.any([deadline, init.signal])
      : deadline;
    const { url, resolvedIps } = await validateOutboundUrl(input, kind, signal);
    const method = init.method ?? "GET";
    if (
      method !== "GET" &&
      (kind !== "backup" || !["PUT", "HEAD", "POST", "DELETE"].includes(method))
    )
      throw Error("Unexpected request method.");
    const headers = new Headers(init.headers);
    headers.set("host", url.host);
    headers.set("accept-encoding", "identity");
    const data = init.body;
    if (data != null) {
      const size = data instanceof Uint8Array ? data.byteLength : init.size;
      if (!Number.isSafeInteger(size)) throw Error("Unsupported body");
      headers.set("content-length", String(size));
    }
    signal.throwIfAborted();
    // Use a numeric destination, a fresh connection, and the original DNS identity for TLS and HTTP.
    return new Promise<Response>((resolve, reject) => {
      const req = https.request(
        {
          hostname: resolvedIps[0]!,
          port: 443,
          servername: url.hostname,
          rejectUnauthorized: true,
          agent: false,
          method,
          path: url.pathname + url.search,
          headers: Object.fromEntries(headers),
          signal,
          maxHeaderSize: 16384,
        },
        async (res) => {
          try {
            const status = res.statusCode ?? 0;
            if (
              status < 200 ||
              status >= 600 ||
              (status >= 300 && status < 400)
            )
              throw Error("Unexpected upstream response.");
            if (
              res.headers["content-encoding"] &&
              res.headers["content-encoding"] !== "identity"
            )
              throw Error("Unsupported response encoding.");
            const empty = method === "HEAD" || status === 204 || status === 205;
            const cap = budgets[kind];
            if (!empty && Number(res.headers["content-length"]) > cap)
              throw Error("Response too large.");
            const chunks: Buffer[] = [];
            let bytes = 0;
            for await (const chunk of res) {
              bytes += chunk.length;
              if (bytes > cap) throw Error("Response too large.");
              chunks.push(chunk);
            }
            if (!res.complete) throw Error("Incomplete response.");
            const metadata = new Headers();
            for (const [key, value] of Object.entries(res.headers)) {
              if (typeof value === "string") metadata.set(key, value);
            }
            resolve(
              new Response(
                empty ? null : new Uint8Array(Buffer.concat(chunks)),
                { status, headers: metadata },
              ),
            );
          } catch (error) {
            res.destroy();
            reject(error);
          }
        },
      );
      req.once("error", reject);
      if (data && !(data instanceof Uint8Array))
        pipeline(Readable.from(data, { objectMode: false }), req).catch(
          (error) => {
            req.destroy();
            reject(error);
          },
        );
      else req.end(data ?? undefined);
    });
  };
}
export const outbound = {
  backup: requestFor("backup"),
  github: requestFor("manifest"),
  diagnostics: requestFor("diagnostics"),
  vocabulary: requestFor("vocabulary"),
};
