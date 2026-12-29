import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { db, orgUsersTable, notificationPreferencesTable, notificationDeliveriesTable as deliveries } from "@workspace/db";
import { requirePermission } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { resolveMail } from "../lib/integration-store";
import { sendMail, describeMailError } from "../lib/mail";
import { allowedKinds } from "../lib/notifications";
import { createRateLimiter } from "../lib/rate-limit";

const router: IRouter = Router();
const testLimiter = createRateLimiter({ label: "email test", max: 5, windowMs: 15 * 60_000 });

async function chosen(userId: number): Promise<string[]> {
  const [row] = await db.select().from(notificationPreferencesTable).where(eq(notificationPreferencesTable.userId, userId));
  return row?.kinds.split(",").filter(Boolean) ?? [];
}

router.get("/auth/notifications", async (req, res, next) => {
  try {
    const user = req.operator!.user;
    const allowed = allowedKinds(user.role);
    res.json({
      emailAvailable: Boolean((await resolveMail()).config),
      allowed,
      chosen: (await chosen(user.id)).filter((kind) => (allowed as string[]).includes(kind)),
    });
  } catch (err) {
    next(err);
  }
});

router.put("/auth/notifications", async (req, res, next) => {
  try {
    const user = req.operator!.user;
    const allowed: string[] = allowedKinds(user.role);
    const kinds = (req.body as { chosen?: unknown } | undefined)?.chosen;
    if (!Array.isArray(kinds) || !kinds.every((k) => typeof k === "string" && allowed.includes(k))) {
      res.status(400).json({ error: "Choose from the alerts your role may receive.", code: "VALIDATION_ERROR" });
      return;
    }
    const value = [...new Set(kinds as string[])].join(",");
    await db
      .insert(notificationPreferencesTable)
      .values({ userId: user.id, kinds: value })
      .onConflictDoUpdate({ target: notificationPreferencesTable.userId, set: { kinds: value } });
    res.json({ chosen: value.split(",").filter(Boolean) });
  } catch (err) {
    next(err);
  }
});

// Status and history only. Host settings, above all the password, are never returned.
router.get("/system/email", requirePermission("canManageSettings"), async (_req, res, next) => {
  try {
    const { config, problem } = await resolveMail();
    const history = await db
      .select({ id: deliveries.id, kind: deliveries.kind, status: deliveries.status, issue: deliveries.issue, at: deliveries.updatedAt, email: orgUsersTable.email })
      .from(deliveries)
      .innerJoin(orgUsersTable, eq(orgUsersTable.id, deliveries.userId))
      .orderBy(desc(deliveries.updatedAt))
      .limit(50);
    res.json({ configured: Boolean(config), problem, from: config?.from ?? null, publicUrl: config?.publicUrl ?? null, history });
  } catch (err) {
    next(err);
  }
});

// Only ever to the administrator asking, so it cannot be used to mail others.
router.post("/system/email/test", requirePermission("canManageSettings"), testLimiter, async (req, res, next) => {
  try {
    const { config } = await resolveMail();
    if (!config) {
      res.status(409).json({ error: "Email is not set up on this server.", code: "EMAIL_DISABLED" });
      return;
    }
    const to = req.operator!.user.email;
    let issue: string | null = null;
    try {
      await sendMail({ to, subject: "Mondoir Collection Manager: test message", text: "Email delivery from your installation works." }, config);
    } catch (err) {
      issue = describeMailError(err);
    }
    await recordAuditEvent({
      req,
      procedure: "Access & Identity",
      action: "EMAIL_TEST",
      entityType: "email",
      summary: issue ? `Email test to ${to} failed: ${issue}` : `Email test accepted for ${to}.`,
    });
    if (issue) res.status(502).json({ error: issue, code: "EMAIL_FAILED" });
    else res.json({ sentTo: to });
  } catch (err) {
    next(err);
  }
});

export default router;
