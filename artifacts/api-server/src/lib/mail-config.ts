// The settings of one mail server, and how the server variables describe them.
// Settings entered in the application are resolved in integration-store.ts.
export interface MailConfig {
  host: string;
  port: number;
  security: "starttls" | "tls";
  user: string;
  password: string;
  from: string;
  publicUrl: string;
  /** Entered in the application, so the address is checked before connecting. */
  checkDestination?: boolean;
}

export const ADDRESS = /^[^\s<>()",;:\\@]+@[A-Za-z0-9.-]+$/;

/** Links in email use this address only, never anything taken from a request. */
export function canonicalUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return url.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function readMailConfig(env: NodeJS.ProcessEnv = process.env): { config: MailConfig | null; problem: string | null } {
  const get = (name: string) => env[`MONDOIR_CM_${name}`]?.trim() ?? "";
  const host = get("SMTP_HOST");
  if (!host) return { config: null, problem: null };
  const security = get("SMTP_SECURITY") || "starttls";
  const port = Number(get("SMTP_PORT") || (security === "tls" ? 465 : 587));
  const user = get("SMTP_USER");
  const password = env["MONDOIR_CM_SMTP_PASSWORD"] ?? "";
  const from = get("MAIL_FROM");
  const publicUrl = canonicalUrl(get("PUBLIC_URL"));
  const problem =
    !/^[A-Za-z0-9.-]+$|^[0-9a-fA-F:]+$/.test(host) ? "MONDOIR_CM_SMTP_HOST is not a host name."
    : security !== "starttls" && security !== "tls" ? "MONDOIR_CM_SMTP_SECURITY must be starttls or tls."
    : !Number.isInteger(port) || port < 1 || port > 65535 ? "MONDOIR_CM_SMTP_PORT is not a port."
    : !ADDRESS.test(from) ? "MONDOIR_CM_MAIL_FROM must be an email address."
    : !publicUrl ? "MONDOIR_CM_PUBLIC_URL must be the https address of this installation."
    : Boolean(user) !== Boolean(password) ? "Set both MONDOIR_CM_SMTP_USER and MONDOIR_CM_SMTP_PASSWORD, or neither."
    : null;
  if (problem) return { config: null, problem };
  return { config: { host, port, security: security as MailConfig["security"], user, password, from, publicUrl: publicUrl! }, problem: null };
}
