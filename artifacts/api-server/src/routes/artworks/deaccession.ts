// Formal deaccession and disposal. Registrars and Super Admins only. The
// register is annotated and nothing is deleted. Where a second person with that
// authority exists, one records the disposal and another confirms it.
import { Router, type IRouter, type Request, type RequestHandler } from "express";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import { db, artworksTable, orgUsersTable } from "@workspace/db";
import { GetArtworkParams } from "@workspace/api-zod";
import { formatArtworkRow, locationNames } from "../../lib/artwork-row";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { today } from "../../lib/calendar-date";
import { approval, disposalInput, lockedWork, requireClearCustody } from "../../lib/disposal";
import { inputIssue } from "../../lib/input-issue";
import { normalizeDecimalMoney, requireCurrencyScale } from "../../lib/money";
import { organisationCurrency } from "../../lib/organisation-currency";
import { invalidateReview, type Tx } from "../../lib/publication-policy";

const router: IRouter = Router();
const AUTHORITY = ["super_admin", "registrar"];
const pending = approval.extend({ requestedByIdentity: z.string(), requestedBy: z.string(), requestedAt: z.string() });
type Pending = z.infer<typeof pending>;
type Work = typeof artworksTable.$inferSelect;

const refuse = (message: string, code = "VALIDATION_ERROR", statusCode = 400): never => {
  throw Object.assign(new Error(message), { code, statusCode });
};
const authority: RequestHandler = (req, res, next) =>
  AUTHORITY.includes(req.operator?.user.role ?? "")
    ? next()
    : void res.status(403).json({ error: "Only Super Admin or Registrar roles may execute a formal deaccession.", code: "FORBIDDEN" });
const workId = (req: Request) => GetArtworkParams.safeParse(req.params).data?.id ?? refuse("Invalid artwork ID.");

async function person(tx: Tx, req: Request) {
  const [me] = await tx.select({ identity: orgUsersTable.identity, name: orgUsersTable.fullName }).from(orgUsersTable).where(eq(orgUsersTable.id, req.operator!.user.id));
  return me ?? refuse("Sign in again.", "FORBIDDEN", 403);
}
/** Active accounts that could confirm. A temporary lockout does not remove one, so nobody can lock a colleague out to skip them. */
const others = (tx: Tx, req: Request) =>
  tx.select({ id: orgUsersTable.id }).from(orgUsersTable).where(and(ne(orgUsersTable.id, req.operator!.user.id), eq(orgUsersTable.status, "active"), inArray(orgUsersTable.role, AUTHORITY))).limit(1);

async function disposable(tx: Tx, id: number): Promise<Work> {
  const work = await lockedWork(tx, id);
  if (work.legalStatus === "deaccessioned" || work.status === "deaccessioned")
    refuse("This artwork has already been formally deaccessioned.", "ALREADY_DEACCESSIONED", 409);
  if (!work.accessionNumber?.trim() || work.numberType !== "accession" || work.legalStatus !== "permanent_collection")
    refuse("Only permanent accessioned collection records may be formally deaccessioned.", "NOT_PERMANENT_ACCESSION", 409);
  await requireClearCustody(tx, work);
  return work;
}

async function execute(tx: Tx, req: Request, work: Work, decision: z.infer<typeof approval>) {
  const { method, approvedBy, approvalDate, minuteReference, recipient, reason, confirmedBy } = decision;
  // Proceeds stay out of the notes: people without valuation access can read those.
  const annotation = `[Deaccessioned ${approvalDate} | Method: ${method} | Approved by: ${approvedBy} (Ref: ${minuteReference})${recipient ? ` | Recipient: ${recipient}` : ""}${confirmedBy ? ` | Confirmed by: ${confirmedBy}` : ""} | Reason: ${reason}]`;
  await invalidateReview(tx, [work.id], req, "deaccessioned");
  const [row] = await tx
    .update(artworksTable)
    .set({
      status: "deaccessioned",
      legalStatus: "deaccessioned",
      custodyRecord: JSON.stringify(decision),
      disposalRequest: null,
      isPublished: false,
      curatorialNotes: work.curatorialNotes ? `${work.curatorialNotes}\n\n${annotation}` : annotation,
      updatedAt: new Date(),
    })
    .where(and(eq(artworksTable.id, work.id), isNull(artworksTable.deletedAt), eq(artworksTable.legalStatus, "permanent_collection")))
    .returning();
  if (!row) refuse("Artwork state changed concurrently; deaccession aborted.", "STATE_CONFLICT", 409);
  await recordAuditEvent({
    req, tx, procedure: "Deaccessioning & Disposal", action: "DEACCESSION", entityType: "artwork", entityId: work.id,
    summary: `Formally deaccessioned ${work.accessionNumber} (${work.title}) via ${method} (Ref: ${minuteReference}).`,
    details: { previousStatus: work.status, previousLegalStatus: work.legalStatus, previousLocationId: work.currentLocationId, ...decision },
  });
  return row!;
}
const view = async (req: Request, row: Work) =>
  formatArtworkRow(row, await locationNames([row.normalLocationId, row.currentLocationId]), Boolean(req.operator?.permissions.canViewValuations));

router.post("/artworks/:id/deaccession", requirePermission("canMutateCatalogue"), authority, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const given = Object.fromEntries(Object.entries({ ...body, method: body["disposalMethod"], disposalMethod: undefined }).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = disposalInput.safeParse(given);
  if (!parsed.success) refuse(inputIssue(parsed.error, "Provide the governing decision, reference, method and a valid non-future approval date."));
  const id = workId(req);
  const done = await db.transaction(async (tx) => {
    const work = await disposable(tx, id);
    if (work.disposalRequest) refuse("A disposal is already waiting for a second person.", "DISPOSAL_PENDING", 409);
    const decision = { ...parsed.data! };
    if (decision.proceeds !== undefined) {
      decision.proceeds = normalizeDecimalMoney(decision.proceeds);
      decision.proceedsCurrency = await organisationCurrency(tx, decision.proceedsCurrency);
      requireCurrencyScale(decision.proceeds, decision.proceedsCurrency);
    } else delete decision.proceedsCurrency;
    if (!(await others(tx, req)).length) return { row: await execute(tx, req, work, decision) };
    const me = await person(tx, req);
    const request: Pending = { ...decision, requestedByIdentity: me.identity, requestedBy: me.name, requestedAt: new Date().toISOString() };
    await tx.update(artworksTable).set({ disposalRequest: JSON.stringify(request) }).where(eq(artworksTable.id, id));
    await recordAuditEvent({ req, tx, procedure: "Deaccessioning & Disposal", action: "REQUEST_DISPOSAL", entityType: "artwork", entityId: id, summary: `Asked for a second approval to dispose of ${work.accessionNumber} via ${decision.method}.`, details: request });
    return { request };
  });
  if ("row" in done) res.json(await view(req, done.row!));
  else res.status(202).json({ pendingApproval: true });
});

router.get("/artworks/:id/disposal-request", authority, async (req, res) => {
  const [work] = await db.select({ raw: artworksTable.disposalRequest }).from(artworksTable).where(and(eq(artworksTable.id, workId(req)), isNull(artworksTable.deletedAt)));
  res.set("Cache-Control", "no-store");
  if (!work?.raw) return void res.json({ request: null });
  const { requestedByIdentity, ...request } = pending.parse(JSON.parse(work.raw));
  const me = await db.transaction((tx) => person(tx, req));
  res.json({ request, mayConfirm: me.identity !== requestedByIdentity });
});

const confirmation = z.object({ requestedAt: z.string(), conflictDeclaration: z.string().trim().min(1).max(2000) }).strict();

router.post("/artworks/:id/disposal-request/confirm", requirePermission("canMutateCatalogue"), authority, async (req, res) => {
  const parsed = confirmation.safeParse(req.body);
  if (!parsed.success) refuse("Declare any conflict of interest, or state that there is none.");
  const id = workId(req);
  const row = await db.transaction(async (tx) => {
    const work = await disposable(tx, id);
    if (!work.disposalRequest) refuse("No disposal is waiting for approval.", "NOT_FOUND", 404);
    const { requestedByIdentity, requestedAt, ...decision } = pending.parse(JSON.parse(work.disposalRequest!));
    if (requestedAt !== parsed.data!.requestedAt) refuse("The request changed after you opened it. Read it again.", "STATE_CONFLICT", 409);
    const me = await person(tx, req);
    if (me.identity === requestedByIdentity) refuse("A disposal must be confirmed by a different person.", "SELF_APPROVAL_FORBIDDEN", 403);
    if (decision.approvalDate > today()) refuse("The approval date is in the future.");
    return execute(tx, req, work, { ...decision, confirmedBy: me.name, confirmerDeclaration: parsed.data!.conflictDeclaration });
  });
  res.json(await view(req, row));
});

router.delete("/artworks/:id/disposal-request", requirePermission("canMutateCatalogue"), authority, async (req, res) => {
  const id = workId(req);
  await db.transaction(async (tx) => {
    const work = await lockedWork(tx, id);
    if (!work.disposalRequest) refuse("No disposal is waiting for approval.", "NOT_FOUND", 404);
    await tx.update(artworksTable).set({ disposalRequest: null }).where(eq(artworksTable.id, id));
    await recordAuditEvent({ req, tx, procedure: "Deaccessioning & Disposal", action: "WITHDRAW_DISPOSAL", entityType: "artwork", entityId: id, summary: `Withdrew the disposal request for ${work.accessionNumber ?? work.objectNumber}.`, details: JSON.parse(work.disposalRequest!) });
  });
  res.status(204).end();
});

export default router;
