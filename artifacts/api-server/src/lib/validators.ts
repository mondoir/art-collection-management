const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Allows only http://, https://, or internal /api/media/ paths.
 * Blocks javascript:, data:, vbscript:, file:, protocol-relative //, and control characters.
 */
export function isSafeHttpOrMediaUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (trimmed.startsWith("/api/media/") && !trimmed.startsWith("//")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isValidEmailAddress(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return EMAIL_REGEX.test(trimmed);
}

export function isNonNegativeFinite(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  return typeof val === "number" && Number.isFinite(val) && val >= 0;
}


export function extractPgUniqueConflictMessage(err: unknown): string | null {
  const e = err as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  } | null;
  const code = e?.code ?? e?.cause?.code;
  if (code !== "23505") return null;
  const constraint = (e?.constraint ?? e?.cause?.constraint ?? "").toLowerCase();
  if (constraint.includes("loan")) return "Loan number is already in use.";
  if (constraint.includes("accession")) return "Accession number is already in use.";
  if (constraint.includes("public_slug")) return "Public slug is already in use.";
  if (constraint.includes("object_number")) return "Object number is already in use.";
  if (constraint.includes("reference")) return "Entry/exit reference number is already in use.";
  if (constraint.includes("acquisition")) return "Acquisition number is already in use.";
  if (constraint.includes("location") || constraint.includes("code")) return "Location code is already in use.";
  if (constraint.includes("email")) return "Email address is already in use.";
  if (constraint.includes("api_key")) return "API key name or prefix is already in use.";
  return "A record with this unique identifier already exists.";
}
