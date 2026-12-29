import { say, serverText } from "./i18n/phrase.ts";
import { getCsrfToken } from "@/components/auth-gate";

export interface SessionEntry {
  key: string;
  current: boolean;
  present: boolean;
  device: string;
  ipAddress: string | null;
  createdAt: string;
  lastActivityAt: string;
}
export interface PresenceSummary {
  userId: number;
  sessions: number;
  present: boolean;
}
export interface SessionPolicy {
  maxSessions: number | null;
  overflow: "replace_oldest" | "deny";
  idleMinutes: number;
  absoluteHours: number;
  adminMaxSessions: number | null;
  adminIdleMinutes: number | null;
  adminAbsoluteHours: number | null;
  presenceSeconds: number;
}

export async function sessionApi<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`.replace(/\/{2,}/g, "/"), {
    method,
    credentials: "include",
    headers: {
      ...(method === "GET" ? {} : { "X-CSRF-Token": getCsrfToken() }),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error ? serverText(data.error) : say("Request failed ({status}).", { status: res.status })), { status: res.status });
  return data as T;
}
