// Who may talk to the wizard: one browser, on this computer, once.
import crypto from "node:crypto";

const COOKIE = "mondoir_installer_sid";
const digest = (value) => crypto.createHash("sha256").update(value).digest();
/** Any input is comparable: digests always have the same number of bytes. */
const same = (given, expected) =>
  crypto.timingSafeEqual(digest(String(given ?? "")), digest(expected));

export function createAccess(lifetimeMs = 10 * 60_000) {
  const code = crypto.randomBytes(24).toString("hex");
  const session = crypto.randomBytes(32).toString("hex");
  const expires = Date.now() + lifetimeMs;
  let redeemed = false;
  return {
    code,
    /** The session cookie for a valid code, or null. */
    redeem(given) {
      if (!same(given, code) || redeemed || Date.now() > expires) return null;
      redeemed = true;
      return `${COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/`;
    },
    allows(cookieHeader) {
      return String(cookieHeader ?? "")
        .split(";")
        .map((part) => part.trim())
        .filter((part) => part.startsWith(`${COOKIE}=`))
        .some((part) => same(part.slice(COOKIE.length + 1), session));
    },
  };
}
/** Refuse other sites and rebound names. */
export function isLocal(headers, port) {
  const names = [`127.0.0.1:${port}`, `localhost:${port}`];
  const origin = headers.origin?.toLowerCase();
  return (
    names.includes(String(headers.host).toLowerCase()) &&
    (!origin || names.some((name) => origin === `http://${name}`))
  );
}
