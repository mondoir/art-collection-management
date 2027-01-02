// A claim on a policy: what happened, which works, what was asked for and paid.
// Amounts are confidential, so the whole register follows valuation access.
import { Router, type IRouter } from "express";
import { eq, inArray, or } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import { artworksTable, db, incidentsTable, insuranceClaimObjectsTable as objects, insuranceClaimsTable as claims, insurancePoliciesTable as policies } from "@workspace/db";
import { requirePermission } from "../../lib/auth";
import { recordAuditEvent } from "../../lib/audit";
import { today } from "../../lib/calendar-date";
import { inputIssue } from "../../lib/input-issue";
import { normalizeDecimalMoney, requireCurrencyScale } from "../../lib/money";
import { listPage } from "../../lib/page-window";
import { nextRegisterNumber } from "../../lib/register-counter";
import { requireRevision } from "../../lib/revision";
import { isoDateField } from "./shared";

const router: IRouter = Router();
const CLOSED = ["settled", "declined", "withdrawn"];
const money = z.string().trim().regex(/^\d{1,14}(\.\d{1,4})?$/, "Write an amount in figures.").nullable().optional();
const line = z.string().trim().max(300).nullable().optional();
const long = z.string().trim().max(4000).nullable().optional();
const day = isoDateField.nullable().optional();
const fields = { claimedAmount: money, excessAmount: money, settledAmount: money, settlementDate: day, documentReference: line, notes: long };
const created = z.object({
  policyNumber: z.string().trim().min(1).max(200),
  incidentNumber: line,
  objectNumbers: z.string().trim().min(1).max(4000),
  notifiedDate: isoDateField,
  ...fields,
});
const changed = z.object({ status: z.enum(["notified", "assessing", "agreed", "settled", "declined", "withdrawn"]).optional(), revision: z.number().int(), ...fields });
type Row = typeof claims.$inferSelect;

const refuse = (message: string, statusCode = 400, code = "VALIDATION_ERROR"): never => {
  throw Object.assign(new Error(message), { statusCode, code });
};
/** Amounts as the currency of the claim allows them. */
function amounts(values: Record<string, unknown>, currency: string) {
  const out: Record<string, string | null> = {};
  for (const key of ["claimedAmount", "excessAmount", "settledAmount"]) {
    const given = values[key] as string | null | undefined;
    if (given === undefined) continue;
    out[key] = given === null ? null : normalizeDecimalMoney(given);
    if (out[key]) requireCurrencyScale(out[key], currency);
  }
  return out;
}
function checkDates(notified: string, settlement: string | null | undefined) {
  if (notified > today()) refuse("The date the insurer was told cannot be in the future.");
  if (settlement && settlement < notified) refuse("A claim cannot be settled before the insurer was told.");
}

/** Each claim with its policy, incident and works as people know them. */
async function described(rows: Row[]) {
  const ids = rows.map((r) => r.id);
  const linked = ids.length
    ? await db.select({ claimId: objects.claimId, number: artworksTable.objectNumber, accession: artworksTable.accessionNumber }).from(objects).innerJoin(artworksTable, eq(artworksTable.id, objects.artworkId)).where(inArray(objects.claimId, ids))
    : [];
  const policyRows = ids.length ? await db.select({ id: policies.id, number: policies.policyNumber }).from(policies).where(inArray(policies.id, rows.map((r) => r.policyId))) : [];
  const incidentIds = rows.flatMap((r) => (r.incidentId ? [r.incidentId] : []));
  const incidentRows = incidentIds.length ? await db.select({ id: incidentsTable.id, number: incidentsTable.incidentNumber }).from(incidentsTable).where(inArray(incidentsTable.id, incidentIds)) : [];
  return rows.map((row) => ({
    ...row,
    policyNumber: policyRows.find((p) => p.id === row.policyId)?.number ?? "",
    incidentNumber: incidentRows.find((i) => i.id === row.incidentId)?.number ?? null,
    objectNumbers: linked.filter((l) => l.claimId === row.id).map((l) => l.accession ?? l.number),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

router.get("/insurance-claims", requirePermission("canViewValuations"), async (req, res) => {
  res.json(await described(await listPage(req, res, claims, claims.createdAt)));
});

router.post("/insurance-claims", requirePermission("canViewValuations"), requirePermission("canManageLoans"), async (req, res) => {
  const parsed = created.safeParse(req.body);
  if (!parsed.success) refuse(inputIssue(parsed.error, "Invalid claim."));
  const data = parsed.data!;
  checkDates(data.notifiedDate, data.settlementDate);
  const wanted = [...new Set(data.objectNumbers.split(/[,\n;]/).map((n) => n.trim()).filter(Boolean))];
  if (!wanted.length || wanted.length > 500) refuse("Name at least one object number, and no more than 500.");
  const row = await db.transaction(async (tx) => {
    const [policy] = await tx.select().from(policies).where(eq(policies.policyNumber, data.policyNumber)).for("share");
    if (!policy) refuse("No policy has that number.");
    const [incident] = data.incidentNumber ? await tx.select().from(incidentsTable).where(eq(incidentsTable.incidentNumber, data.incidentNumber)).for("share") : [];
    if (data.incidentNumber && !incident) refuse("No incident has that number.");
    const works = await tx.select({ id: artworksTable.id, number: artworksTable.objectNumber, accession: artworksTable.accessionNumber }).from(artworksTable).where(or(inArray(artworksTable.objectNumber, wanted), inArray(artworksTable.accessionNumber, wanted)));
    const missing = wanted.find((n) => !works.some((w) => w.number === n || w.accession === n));
    if (missing) refuse(`No object has the number ${missing}.`);
    const claimNumber = `CLM-${today().slice(0, 4)}-${await nextRegisterNumber(tx, "seq_insurance_claim")}`;
    const [made] = await tx.insert(claims).values({
      claimNumber, policyId: policy!.id, incidentId: incident?.id ?? null, notifiedDate: data.notifiedDate, currency: policy!.currency,
      documentReference: data.documentReference || null, notes: data.notes || null, settlementDate: data.settlementDate ?? null, ...amounts(data, policy!.currency),
    }).returning();
    await tx.insert(objects).values([...new Set(works.map((w) => w.id))].map((artworkId) => ({ claimId: made!.id, artworkId })));
    await recordAuditEvent({ req, tx, procedure: "Insurance", action: "CREATE_CLAIM", entityType: "insurance_claim", entityId: made!.id, summary: `Opened claim ${claimNumber} on policy ${policy!.policyNumber} for ${works.length} object(s).` });
    return made!;
  });
  res.status(201).json((await described([row]))[0]);
});

router.patch("/insurance-claims/:id", requirePermission("canViewValuations"), requirePermission("canManageLoans"), async (req, res) => {
  const parsed = changed.safeParse(req.body);
  if (!parsed.success) refuse(inputIssue(parsed.error, "Invalid claim."));
  const { revision: _revision, ...data } = parsed.data!;
  const row = await db.transaction(async (tx) => {
    const [before] = await tx.select().from(claims).where(eq(claims.id, Number(req.params["id"]) || 0)).for("update");
    if (!before) refuse("Claim not found.", 404, "NOT_FOUND");
    requireRevision(req.body, before!.revision);
    if (CLOSED.includes(before!.status)) refuse("A closed claim cannot be changed.", 409, "TERMINAL_RECORD_IMMUTABLE");
    const values = { ...data, ...amounts(data, before!.currency) };
    const next = { ...before!, ...values };
    checkDates(next.notifiedDate, next.settlementDate);
    if (next.status === "settled" && (next.settledAmount == null || !next.settlementDate)) refuse("A settled claim needs the amount paid and the date.");
    const [after] = await tx.update(claims).set({ ...values, revision: before!.revision + 1, updatedAt: new Date() }).where(eq(claims.id, before!.id)).returning();
    await recordAuditEvent({ req, tx, procedure: "Insurance", action: "UPDATE_CLAIM", entityType: "insurance_claim", entityId: after!.id, summary: `Updated claim ${after!.claimNumber} (${after!.status}).`, details: { before, after } });
    return after!;
  });
  res.json((await described([row]))[0]);
});

export default router;
