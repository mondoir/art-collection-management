import { z, VerifyHandoverBody } from "@workspace/api-zod";
import {
  db,
  artworksTable as works,
  permanentRegisterTable as ledger,
} from "@workspace/db";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Request } from "express";
import { recordAuditEvent } from "./audit";
import { today } from "./calendar-date";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Work = typeof works.$inferSelect;
const text = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes("\0"));
const date = z.iso
  .date()
  .refine(
    (value) =>
      value >= "0001-01-01" && value <= today(),
  );
export const approval = z
  .object({
    reason: text,
    approvedBy: text,
    minuteReference: text,
    approvalDate: date,
    method: z.enum(["sale", "transfer", "destruction", "return"]),
    recipient: text.optional(),
    // Optional so that decisions recorded before 1.4.0 still read.
    donorRestrictions: text.optional(),
    conflictDeclaration: text.optional(),
    proceeds: z.string().trim().regex(/^\d{1,14}(\.\d{1,4})?$/).optional(),
    proceedsCurrency: z.string().length(3).optional(),
    requestedBy: text.optional(),
    confirmedBy: text.optional(),
    confirmerDeclaration: text.optional(),
  })
  .strict();
/** What somebody recording a disposal now must answer. */
export const disposalInput = approval
  .omit({ requestedBy: true, confirmedBy: true, confirmerDeclaration: true })
  .extend({ donorRestrictions: text, conflictDeclaration: text })
  .strict()
  .refine((v) => v.method === "destruction" || !!v.recipient, "A sale, transfer or return needs a recipient.")
  .refine((v) => v.method === "sale" || v.proceeds === undefined, "Only a sale has proceeds.");
export const evidence = VerifyHandoverBody.strict()
  .extend({
    date,
    verifiedBy: z.string().trim().min(2).max(200),
    reference: z.string().trim().min(2).max(300),
  })
  .refine(
    (v) => ![v.reference, v.verifiedBy].some((t) => /[\u0000-\u001f]/.test(t)),
  );
const decision = approval
  .extend({ handover: evidence.optional() })
  .refine((v) => !v.handover || v.handover.date >= v.approvalDate);
export function readDecision(raw: string) {
  return decision.parse(JSON.parse(raw));
}
function fail(
  message: string,
  code = "ACTIVE_CUSTODY_CONFLICT",
  statusCode = 409,
): never {
  throw Object.assign(new Error(message), { code, statusCode });
}
// Call only after locking the artwork. Never lock a loan or receipt here: those
// writers may already own a parent row and must serialize on the same artwork.
export async function requireClearCustody(tx: Tx, work: Work, releasingReceipt?:number) {
  const id = work.id;
  if (
    [
      "on_loan_out",
      "on_loan_in",
      "in_conservation",
      "returned_to_lender",
    ].includes(work.status)
  )
    fail("Resolve the current custody status first.");
  const result = await tx.execute<{ blocker: string }>(sql`
 SELECT CASE
 WHEN EXISTS (SELECT FROM loans l WHERE l.status NOT IN ('returned','cancelled') AND (l.artwork_id=${id} OR l.artwork_ids_json::jsonb @> jsonb_build_array(${id}::int) OR EXISTS(SELECT FROM loan_objects j WHERE j.loan_id=l.id AND j.artwork_id=${id}))) THEN 'loan'
 WHEN EXISTS (SELECT FROM entry_exits e WHERE e.id IS DISTINCT FROM ${releasingReceipt??null}::int AND e.status NOT IN ('completed','closed','returned','acquired','cancelled') AND (e.artwork_id=${id} OR e.artwork_ids_json::jsonb @> jsonb_build_array(${id}::int) OR EXISTS(SELECT FROM entry_exit_objects j WHERE j.entry_exit_id=e.id AND j.artwork_id=${id}))) THEN 'custody receipt'
 WHEN EXISTS (SELECT FROM conservation_treatments WHERE artwork_id=${id} AND status NOT IN ('completed','cancelled')) THEN 'conservation treatment'
 WHEN EXISTS (SELECT FROM collection_uses WHERE artwork_id=${id} AND status NOT IN ('completed','cancelled')) THEN 'collection use'
 WHEN EXISTS (SELECT FROM movements m WHERE m.artwork_id=${id} AND (m.moved_at>to_char(current_date,'YYYY-MM-DD') OR (m.planned_return_date IS NOT NULL AND NOT EXISTS(SELECT FROM movements r WHERE r.artwork_id=m.artwork_id AND (r.moved_at,r.id)>(m.moved_at,m.id) AND r.to_location_id=m.from_location_id)))) THEN 'movement or planned return'
 END AS blocker`);
  const blocker = result.rows[0]?.blocker;
  if (blocker)
    fail(
      `Resolve the open ${blocker} before changing custody.`,
      blocker === "loan" ? "ACTIVE_LOAN_CONFLICT" : undefined,
    );
}
export async function lockedWork(tx: Tx, id: number) {
  const [work] = await tx
    .select()
    .from(works)
    .where(and(eq(works.id, id), isNull(works.deletedAt)))
    .for("update");
  if (!work) fail("Artwork not found.", "NOT_FOUND", 404);
  return work;
}
export async function custody(
  id: number,
  req: Request,
  input?: z.infer<typeof evidence>,
) {
  return db.transaction(async (tx) => {
    const work = await lockedWork(tx, id);
    const [latest] = await tx
      .select()
      .from(ledger)
      .where(eq(ledger.registerId, work.registerId))
      .orderBy(desc(ledger.revision))
      .limit(1);
    const record = work.custodyRecord ? readDecision(work.custodyRecord) : null;
    if (
      latest &&
      (latest.custodyRecord !== work.custodyRecord ||
        latest.objectNumber !== work.objectNumber)
    ) {
      if (input) fail("Resolve the permanent register conflict first.");
      return { state: "conflict" };
    }
    if (
      !record ||
      work.legalStatus !== "deaccessioned" ||
      work.status !== "deaccessioned"
    ) {
      if (input) fail("A documented deaccession approval is required.");
      return { state: "unverified" };
    }
    const base = {
      method: record.method,
      approvalDate: record.approvalDate,
      registerId: work.registerId,
    };
    if (!input)
      return {
        ...base,
        state: record.handover ? "completed" : "pending",
        completedOn: record.handover?.date,
      };
    if (input.registerId !== work.registerId || record.handover)
      fail("This work changed or handover has already been recorded.");
    if (input.date < record.approvalDate)
      fail("Handover cannot precede approval.", "INVALID_DATE", 400);
    await requireClearCustody(tx, work);
    const label = record.method === "destruction" ? "Destruction" : "Handover";
    await tx
      .update(works)
      .set({
        custodyRecord: JSON.stringify({ ...record, handover: input }),
        currentLocationId: null,
        updatedAt: new Date(),
        curatorialNotes: [
          work.curatorialNotes,
          `[${label} verified ${input.date} | Ref: ${input.reference}]`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      })
      .where(eq(works.id, id));
    await recordAuditEvent({
      req,
      tx,
      procedure: "Deaccessioning & Disposal",
      action: "VERIFY_HANDOVER",
      entityType: "artwork",
      entityId: id,
      summary: `${label} confirmed for ${work.objectNumber} on ${input.date}.`,
      details: {
        method: record.method,
        previousLocationId: work.currentLocationId,
        reference: input.reference,
      },
    });
    return { ...base, state: "completed", completedOn: input.date };
  });
}
