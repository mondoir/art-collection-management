import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { db } from "@workspace/db";
import { requirePermission, verifyPassword } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { createRateLimiter } from "../lib/rate-limit";
import { INTEGRATIONS, IntegrationRefused, type Integration } from "../lib/integration-input";
import { sendMail, describeMailError } from "../lib/mail";
import { candidateMail, clearIntegration, describeIntegration, rotateSecretKey, saveIntegration, saveMail } from "../lib/integration-store";
import { SecretUnreadable } from "../lib/secret-box";

const router: IRouter = Router();
const manage = requirePermission("canManageSettings");
const changes = createRateLimiter({ label: "integration change", max: 20, windowMs: 15 * 60_000 });
const LABEL: Record<Integration, string> = { smtp: "email server", s3: "off-site storage keys", origin: "installation address" };

function named(req: Request): Integration {
  const name = String(req.params["name"]);
  if (!(INTEGRATIONS as readonly string[]).includes(name)) throw new IntegrationRefused("Unknown integration.", 404, "NOT_FOUND");
  return name as Integration;
}
/** Every change asks for the administrator's own password again. */
async function confirmed(req: Request) {
  const given = (req.body as { currentPassword?: unknown } | undefined)?.currentPassword;
  if (typeof given !== "string" || !(await verifyPassword(given, req.operator?.user.passwordHash)))
    throw new IntegrationRefused("Enter your own password to confirm this change.", 403, "REAUTH_REQUIRED");
}
// Errors are answered here so that no request body reaches the error log.
function answer(work: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await work(req, res);
    } catch (error) {
      if (error instanceof IntegrationRefused || error instanceof SecretUnreadable)
        res.status(error.statusCode).json({ error: error.message, code: error.code });
      else next(error);
    }
  };
}

router.get("/system/integrations", manage, answer(async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ integrations: await Promise.all(INTEGRATIONS.map(describeIntegration)) });
}));

router.put("/system/integrations/mail", manage, changes, answer(async (req, res) => {
  await confirmed(req);
  const body = req.body as Record<string, unknown>;
  await db.transaction(async (tx) => {
    const { secretChanged } = await saveMail(tx, body, req.operator!.user.fullName, req.get("origin"));
    await recordAuditEvent({ req, tx, procedure: "Backup & System Operations", action: "INTEGRATION_SAVE", entityType: "system", summary: `Saved the email server and link address${secretChanged ? " with a new secret" : ""}.` });
  });
  res.json({ smtp: await describeIntegration("smtp"), origin: await describeIntegration("origin") });
}));

router.put("/system/integrations/:name", manage, changes, answer(async (req, res) => {
  const name = named(req);
  await confirmed(req);
  const body = req.body as Record<string, unknown>;
  await db.transaction(async (tx) => {
    const { secretChanged } = await saveIntegration(tx, name, body, body["expectedRevision"], req.operator!.user.fullName, req.get("origin"));
    // What changed, never the values.
    await recordAuditEvent({ req, tx, procedure: "Backup & System Operations", action: "INTEGRATION_SAVE", entityType: "system", summary: `Saved the ${LABEL[name]}${secretChanged ? " with a new secret" : ""}.` });
  });
  res.json(await describeIntegration(name));
}));

router.delete("/system/integrations/:name", manage, changes, answer(async (req, res) => {
  const name = named(req);
  await confirmed(req);
  await db.transaction(async (tx) => {
    await clearIntegration(tx, name, (req.body as Record<string, unknown>)["expectedRevision"], req.operator!.user.fullName);
    await recordAuditEvent({ req, tx, procedure: "Backup & System Operations", action: "INTEGRATION_CLEAR", entityType: "system", summary: `Removed the ${LABEL[name]} entered in the application.` });
  });
  res.json(await describeIntegration(name));
}));

// Tries settings without saving them, so a mistake never replaces a working setup.
router.post("/system/integrations/smtp/test", manage, changes, answer(async (req, res) => {
  await confirmed(req);
  const config = await candidateMail(req.body as Record<string, unknown>);
  const to = req.operator!.user.email;
  let issue: string | null = null;
  try {
    await sendMail({ to, subject: "Mondoir Collection Manager: test message", text: "These email settings work." }, config);
  } catch (error) {
    issue = describeMailError(error);
  }
  await recordAuditEvent({ req, procedure: "Access & Identity", action: "EMAIL_TEST", entityType: "email", summary: issue ? `Test of new email settings failed: ${issue}` : `Test of new email settings accepted for ${to}.` });
  if (issue) res.status(502).json({ error: issue, code: "EMAIL_FAILED" });
  else res.json({ sentTo: to });
}));

router.post("/system/integrations/rotate-key", manage, changes, answer(async (req, res) => {
  await confirmed(req);
  const rotated = await rotateSecretKey((work) =>
    db.transaction(async (tx) => {
      const count = await work(tx);
      await recordAuditEvent({ req, tx, procedure: "Backup & System Operations", action: "INTEGRATION_KEY_ROTATE", entityType: "system", summary: `Replaced the credential encryption key (${count} stored secrets).` });
      return count;
    }),
  );
  res.json({ rotated });
}));

export default router;
