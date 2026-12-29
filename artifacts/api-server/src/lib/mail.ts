import nodemailer from "nodemailer";
import { resolveMail } from "./integration-store";
import type { MailConfig } from "./mail-config";
import { mailDestination } from "./mail-destination";

export interface Message {
  to: string;
  subject: string;
  text: string;
}
const TIMEOUT_MS = 15_000;

/** One message to one recipient over verified TLS. There is no unencrypted mode. */
export async function sendMail(message: Message, settings?: MailConfig): Promise<void> {
  const config = settings ?? (await resolveMail()).config;
  if (!config) throw new Error("Email is not set up on this server.");
  const checked = config.checkDestination ? await mailDestination(config.host, config.port) : null;
  const transport = nodemailer.createTransport({
    host: checked?.address ?? config.host,
    port: config.port,
    secure: config.security === "tls",
    requireTLS: config.security === "starttls",
    auth: config.user ? { user: config.user, pass: config.password } : undefined,
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true, ...(checked?.servername && { servername: checked.servername }) },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
    // Message content is text only and may never be read from files or the network.
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    await transport.sendMail({
      from: { name: "Mondoir Collection Manager", address: config.from },
      to: { name: "", address: message.to },
      subject: message.subject.replace(/[\r\n]+/g, " "),
      text: message.text,
    });
  } finally {
    transport.close();
  }
}

/** A category only. Server replies can quote addresses or credentials. */
export function describeMailError(err: unknown): string {
  const code = String((err as { code?: unknown })?.code ?? "");
  if (code === "EBLOCKED") return "The mail server name points to a private address. Ask the operator to allow this relay.";
  if (code === "SECRET_UNREADABLE") return "The stored mail password cannot be read. Enter it again.";
  if (code === "EAUTH" || code === "ENOAUTH") return "The mail server rejected the user name or password.";
  if (code === "ETLS" || /CERT|SSL|TLS/i.test(code) || /certificate|STARTTLS/i.test(String((err as Error)?.message)))
    return "A trusted encrypted connection to the mail server could not be made.";
  if (code === "ETIMEDOUT") return "The mail server did not answer in time.";
  if (code === "ECONNECTION" || code === "ESOCKET" || code === "EDNS") return "The mail server could not be reached.";
  if (code === "EENVELOPE" || code === "EMESSAGE") return "The mail server refused the sender, recipient or message.";
  return "The message could not be sent.";
}
