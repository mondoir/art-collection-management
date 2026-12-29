// What an administrator may enter for each integration. No database access.
import net from "node:net";
import { ADDRESS, canonicalUrl } from "./mail-config";
import { privateRelays } from "./mail-destination";

export const INTEGRATIONS = ["smtp", "s3", "origin"] as const;
export type Integration = (typeof INTEGRATIONS)[number];
export const PUBLIC_MAIL_PORTS = [25, 465, 587, 2525];

export class IntegrationRefused extends Error {
  constructor(message: string, readonly statusCode = 400, readonly code = "VALIDATION_ERROR") {
    super(message);
  }
}
export type SmtpSettings = { enabled: boolean; host: string; port: number; security: "starttls" | "tls"; user: string; from: string };
export type S3Settings = { provider: string; endpoint: string };
export type OriginSettings = { publicUrl: string };
export type Secret = Record<string, string>;

const text = (value: unknown, max = 253) => (typeof value === "string" && value.length <= max && !/[\r\n\0]/.test(value) ? value.trim() : "");

export function parseSmtp(input: Record<string, unknown>): SmtpSettings {
  const settings: SmtpSettings = {
    enabled: input["enabled"] !== false,
    host: text(input["host"]).toLowerCase(),
    port: Number(input["port"]),
    security: input["security"] === "tls" ? "tls" : "starttls",
    user: text(input["user"], 320),
    from: text(input["from"], 320),
  };
  if (!settings.enabled) return settings;
  if (!/^[a-z0-9.-]+$/.test(settings.host)) throw new IntegrationRefused("Enter the mail server name.");
  if (!Number.isInteger(settings.port) || settings.port < 1 || settings.port > 65535) throw new IntegrationRefused("Enter the mail server port.");
  if (!privateRelays().has(`${settings.host}:${settings.port}`)) {
    if (net.isIP(settings.host) || settings.host === "localhost" || !settings.host.includes("."))
      throw new IntegrationRefused("Use the public name of the mail server. A private relay has to be allowed on the server.");
    if (!PUBLIC_MAIL_PORTS.includes(settings.port)) throw new IntegrationRefused(`Use port ${PUBLIC_MAIL_PORTS.join(", ")}.`);
  }
  if (!ADDRESS.test(settings.from)) throw new IntegrationRefused("Enter the sender email address.");
  return settings;
}

export function parseS3(input: Record<string, unknown>): S3Settings {
  const provider = text(input["provider"], 40);
  const endpoint = text(input["endpoint"], 500).replace(/\/+$/, "");
  if (!/^[a-z0-9_-]+$/.test(provider)) throw new IntegrationRefused("Choose the storage provider.");
  if (endpoint) {
    let url: URL;
    try {
      url = new URL(endpoint);
    } catch {
      throw new IntegrationRefused("Enter the endpoint as an https address.");
    }
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new IntegrationRefused("Enter the endpoint as an https address.");
  }
  return { provider, endpoint };
}

export function parseOrigin(input: Record<string, unknown>): OriginSettings {
  const publicUrl = canonicalUrl(text(input["publicUrl"], 500));
  if (!publicUrl) throw new IntegrationRefused("Enter the https address people use to open this installation.");
  return { publicUrl };
}

/** Which storage service a destination is. Keys entered for one are never sent to another. */
export const storageService = (endpoint: string | null | undefined) => (endpoint ? new URL(endpoint).host.toLowerCase() : "aws");

/** The settings a secret belongs to. Changing any of them needs the secret again. */
export function secretContext(name: Integration, settings: Record<string, unknown>): string {
  const bound =
    name === "smtp" ? [settings["host"], settings["port"], settings["security"], settings["user"]]
    : name === "s3" ? [storageService(settings["endpoint"] as string)]
    : [];
  return JSON.stringify([name, ...bound]);
}

/** The secret fields supplied, or null when none were. */
export function parseSecret(name: Integration, input: Record<string, unknown>): Secret | null {
  const fields = name === "smtp" ? ["password"] : name === "s3" ? ["accessKeyId", "secretAccessKey"] : [];
  const given = fields.filter((field) => input[field] !== undefined && input[field] !== "");
  if (!given.length) return null;
  const secret: Secret = {};
  for (const field of fields) {
    const value = input[field];
    if (typeof value !== "string" || !value || value.length > 500 || /[\r\n\0]/.test(value))
      throw new IntegrationRefused(name === "s3" ? "Enter both the access key ID and the secret access key." : "Enter the password.");
    secret[field] = name === "s3" ? value.trim() : value;
  }
  return secret;
}
