import type { PoolClient } from "pg";

// Drizzle can issue Promise.all reads. pg requires one active query per session.
// Queue the SQL, not the HTTP requests, and fence delayed builders after release.
export function leasedClient(client: PoolClient) {
  let tail = Promise.resolve();
  let closed = false;
  const query = (...args: unknown[]) => {
    if (closed) return Promise.reject(new Error("Collection lease ended"));
    const result = tail.then(
      () => Reflect.apply(client.query, client, args) as Promise<unknown>,
    );
    // Each caller still receives the original rejection, including for ROLLBACK.
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
  return {
    connection: new Proxy(client, {
      get(target, key) {
        return key === "query" ? query : Reflect.get(target, key, target);
      },
    }),
    finish() {
      closed = true;
      return tail;
    },
  };
}
