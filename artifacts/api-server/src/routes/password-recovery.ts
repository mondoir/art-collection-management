import { Router, type IRouter } from "express";
import { setTimeout as delay } from "node:timers/promises";
import { resolveMail } from "../lib/integration-store";
import { sendMail, describeMailError } from "../lib/mail";
import { issueResetToken, redeemResetToken, RESET_MINUTES } from "../lib/password-reset";
import { consume, createRateLimiter } from "../lib/rate-limit";
import { capacity } from "../lib/runtime-capacity";
import { NetworkDenied } from "../lib/network-policy";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const limiter = createRateLimiter({ label: "password recovery", max: 10, windowMs: 15 * 60_000 });
const perAccount = { label: "password recovery account", max: 3, windowMs: 60 * 60_000 };
// The same words whether or not the account exists.
const ACCEPTED = { message: "If that address belongs to an active account, a reset link is on its way." };
const UNAVAILABLE = { error: "Email recovery is not set up on this server.", code: "RECOVERY_DISABLED" };

router.post("/auth/forgot-password", limiter, async (req, res, next) => {
  try {
    const { config } = await resolveMail();
    if (!config) {
      res.status(503).json(UNAVAILABLE);
      return;
    }
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || email.length > 320) {
      res.status(400).json({ error: "Enter your email address.", code: "VALIDATION_ERROR" });
      return;
    }
    // A floor on the response time hides the extra work done for a real account.
    const [issued] = await Promise.all([
      consume(perAccount, email).then((limited) => (limited ? null : issueResetToken(req, email))),
      delay(400),
    ]);
    res.status(202).json(ACCEPTED);
    if (!issued) return;
    // Sent after answering. The fragment keeps the token out of proxy and server logs.
    void sendMail({
      to: issued.user.email,
      subject: "Mondoir Collection Manager: reset your password",
      text: [
        `Hello ${issued.user.fullName},`,
        "",
        `Use this link within ${RESET_MINUTES} minutes to choose a new password:`,
        `${config.publicUrl}/#reset=${issued.token}`,
        "",
        "It works once. If you did not ask for it, ignore this message. Your password is unchanged.",
      ].join("\n"),
    }, config).catch((err) => logger.error({ issue: describeMailError(err) }, "A password reset email was not delivered"));
  } catch (err) {
    next(err);
  }
});

router.post("/auth/reset-password", limiter, capacity("credentials"), async (req, res, next) => {
  try {
    const { token, newPassword } = (req.body ?? {}) as { token?: unknown; newPassword?: unknown };
    if (!(await resolveMail()).config) {
      res.status(503).json(UNAVAILABLE);
      return;
    }
    if (typeof newPassword !== "string" || newPassword.length < 12 || newPassword.length > 200) {
      res.status(400).json({ error: "New password must be at least 12 characters.", code: "VALIDATION_ERROR" });
      return;
    }
    if (typeof token !== "string" || token.length > 100 || !(await redeemResetToken(req, token, newPassword))) {
      res.status(400).json({ error: "This reset link is not valid or has expired. Request a new one.", code: "RESET_INVALID" });
      return;
    }
    res.json({ updated: true });
  } catch (err) {
    if (err instanceof NetworkDenied) res.status(err.statusCode).json({ error: err.message, code: err.code });
    else next(err);
  }
});

export default router;
