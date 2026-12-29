/**
 * Only allows http://, https://, or internal /api/media/ paths for rendered href attributes.
 * Blocks javascript:, data:, vbscript:, file:, and malformed URLs.
 */
export function safeHref(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  if (/^\/api\/documents\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/api/media/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.protocol === "http:" || u.protocol === "https:") return trimmed;
  } catch {
    return null;
  }
  return null;
}
