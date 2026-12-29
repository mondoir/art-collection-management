// Optimistic concurrency for full-record edits. Call under the row lock.
export function requireRevision(body: unknown, current: number): void {
  const expected = (body as { revision?: unknown } | null)?.revision;
  if (typeof expected !== "number" || !Number.isInteger(expected))
    throw Object.assign(new Error("Send the revision of the record you are editing."), { statusCode: 428, status: 428, code: "REVISION_REQUIRED" });
  if (expected !== current)
    throw Object.assign(new Error("Someone else changed this record after you opened it. Nothing was saved."), { statusCode: 409, status: 409, code: "STALE_REVISION" });
}
