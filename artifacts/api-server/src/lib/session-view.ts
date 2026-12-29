import crypto from "node:crypto";
import type { userSessionsTable } from "@workspace/db";

type Row = typeof userSessionsTable.$inferSelect;

/** A handle for naming a session in requests. It grants nothing. */
export const sessionKey = (id: string) => crypto.createHash("sha256").update(`session-key:${id}`).digest("hex").slice(0, 24);

/** Coarse on purpose: enough to recognise your own devices. */
export function deviceName(agent: string | null): string {
  const match = (table: [RegExp, string][]) => table.find(([pattern]) => pattern.test(agent ?? ""))?.[1];
  const browser = match([[/Edg\//, "Edge"], [/OPR\//, "Opera"], [/Firefox\//, "Firefox"], [/Chrome\//, "Chrome"], [/Safari\//, "Safari"]]);
  const system = match([[/Windows/, "Windows"], [/Android/, "Android"], [/iPhone|iPad/, "iOS"], [/Mac OS/, "macOS"], [/Linux/, "Linux"]]);
  return [browser, system].filter(Boolean).join(" · ");
}

/** Present means real input within the window. A closed tab falls out of it by itself. */
export const isPresent = (row: Pick<Row, "lastSeenAt">, presenceSeconds: number, now: Date) =>
  now.getTime() - row.lastSeenAt.getTime() <= presenceSeconds * 1000;

export function describeSession(row: Row, presenceSeconds: number, currentId: string, now: Date) {
  return {
    key: sessionKey(row.id),
    current: row.id === currentId,
    present: isPresent(row, presenceSeconds, now),
    device: deviceName(row.userAgent),
    ipAddress: row.ipAddress,
    createdAt: row.createdAt.toISOString(),
    lastActivityAt: row.lastSeenAt.toISOString(),
  };
}
