import { serverText } from "@/lib/i18n/phrase";
import { getCsrfToken } from "@/components/auth-gate";

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const base = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
  const res = await fetch(`${base}/api${path}`, {
    credentials: "include",
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": getCsrfToken(),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(serverText(body.error ?? "") || res.statusText);
  }
  return res.json() as Promise<T>;
}
