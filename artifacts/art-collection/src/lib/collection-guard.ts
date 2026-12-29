// A restore replaces every record and reuses their numbers. Each change this
// page sends names the collection it was loaded from, and the page starts over
// once that collection has been replaced.
import { sendInSession } from "./session-context.ts";

const HEADER = "X-Collection-Generation";
let loaded: number | null = null;
let installed = false;

export const replaced = (previous: number | null, next: number) => previous !== null && previous !== next;

function apiPath(input: RequestInfo | URL) {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
  return url.origin === window.location.origin && url.pathname.includes("/api/") ? url.pathname : null;
}

export function bindCollection(generation: number | undefined) {
  if (generation === undefined) return;
  if (replaced(loaded, generation)) return window.location.reload();
  loaded = generation;
  guardRequests();
}

export function guardRequests() {
  if (installed) return;
  installed = true;
  const send = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const path = apiPath(input);
    if (!path) return send(input, init);
    const changes = method !== "GET" && method !== "HEAD";
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (changes && loaded !== null) headers.set(HEADER, String(loaded));
    const response = await sendInSession(path, headers, changes, () => send(input, changes ? { ...init, headers } : init));
    if (changes && response.status === 409) {
      const body = (await response.clone().json().catch(() => null)) as { code?: string } | null;
      if (body?.code === "COLLECTION_REPLACED") window.location.reload();
    }
    return response;
  };
}
