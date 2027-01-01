import { createHash } from "node:crypto";
import type { Request } from "express";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import {
  db,
  orgSettingsTable as settings,
  orgUsersTable as users,
  userSessionsTable as sessions,
} from "@workspace/db";
import { RepairCurrencyBody, z } from "@workspace/api-zod";
import { recordAuditEvent } from "./audit";
import { verifyPassword } from "./auth";
import { unlocked } from "./admin-continuity";
import { recordFailedCredential } from "./credential-failures";
import {
  currencyError,
  requireCurrency,
  type CurrencyTransaction,
} from "./organisation-currency";
import { parseCurrencyCodeOrNull } from "./money";

export const correction = RepairCurrencyBody.strict().refine(
  (v) =>
    v.preserveRecords &&
    v.reason.trim().length >= 10 &&
    !/[\u0000-\u001f]/.test(v.reason) &&
    !!parseCurrencyCodeOrNull(v.code),
);
async function review(tx: CurrencyTransaction, write: boolean) {
  const rows = await tx
    .select()
    .from(settings)
    .limit(2)
    .for(write ? "update" : "share");
  if (rows.length !== 1)
    currencyError("Review organisation settings before continuing.");
  const row = rows[0]!;
  const { rows: breakdown } = await tx.execute<{
    category: string;
    code: string;
    records: number;
  }>(sql`
 SELECT category,code,count(*)::int AS records FROM (
 SELECT 'Catalogue' AS category,valuation_currency AS code FROM artworks
 UNION ALL SELECT 'Valuations',currency FROM valuations
 UNION ALL SELECT 'Loans',currency FROM loans
 UNION ALL SELECT 'Conservation',currency FROM conservation_treatments
 UNION ALL SELECT 'Insurance',currency FROM insurance_policies
 ) entries GROUP BY category,code ORDER BY category,code`);
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        row.id,
        row.updatedAt,
        row.currencyCode,
        row.currencySymbol,
        breakdown,
      ]),
    )
    .digest("hex");
  return {
    id: row.id,
    view: { revision, current: row.currencyCode, breakdown },
  };
}
export async function currencyReview(
  req: Request,
  input?: z.infer<typeof correction>,
) {
  const op = req.operator;
  if (!op || op.user.role !== "super_admin")
    currencyError("Super administrator required.", 403, "FORBIDDEN");
  const repaired = db.transaction(async (tx) => {
    const [actor] = await tx
      .select()
      .from(users)
      .where(eq(users.id, op.user.id))
      .for("share");
    const [active] = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.id, op.sessionId),
          eq(sessions.userId, op.user.id),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, new Date()),
        ),
      )
      .for("share");
    if (
      !active ||
      actor?.status !== "active" ||
      actor.role !== "super_admin" ||
      actor.mustChangePassword
    )
      currencyError(
        "An active super administrator session is required.",
        403,
        "FORBIDDEN",
      );
    if (input && (!unlocked(actor) || !await verifyPassword(input.currentPassword, actor.passwordHash)))
      currencyError("Reauthentication failed.", 403, "REAUTH_REQUIRED");
    const { id, view } = await review(tx, !!input);
    if (!input) return view;
    if (view.revision !== input.revision)
      currencyError(
        "Currency records changed. Reload the review and confirm again.",
        409,
        "STALE_CURRENCY_REVIEW",
      );
    const code = requireCurrency(input.code);
    if (code === view.current)
      currencyError("Choose a different base currency.", 400);
    await tx
      .update(settings)
      .set({ currencyCode: code, currencySymbol: code, updatedAt: new Date() })
      .where(eq(settings.id, id));
    await recordAuditEvent({
      req,
      tx,
      entityType: "org_settings",
      entityId: id,
      procedure: "Organisation settings",
      action: "REPAIR_BASE_CURRENCY",
      summary: `Corrected base currency from ${view.current || "unset"} to ${code}. Stored denominations unchanged.`,
      details: {
        previous: view.current,
        code,
        reason: input.reason.trim(),
        breakdown: view.breakdown,
      },
    });
    return (await review(tx, false)).view;
  });
  // A wrong password is counted once the transaction has released the account.
  return repaired.catch(async (error: unknown) => {
    if (input && (error as { code?: string }).code === "REAUTH_REQUIRED") await recordFailedCredential(req, op.user.id);
    throw error;
  });
}
