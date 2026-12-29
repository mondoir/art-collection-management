import { CreateEntryExitBody, ReturnDepositBody, z } from "@workspace/api-zod";
import {
  db,
  artworksTable,
  entryExitsTable,
  entryExitObjectsTable,
} from "@workspace/db";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { readDecision } from "./disposal";
import { today } from "./calendar-date";
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Receipt = typeof entryExitsTable.$inferSelect;
export type Work = typeof artworksTable.$inferSelect;
export { today };
const date = z.iso.date().refine((d) => d >= "0001-01-01");
const actual = date.refine((d) => d <= today());
const id = z.int().positive().max(2147483647);
const text = z
  .string()
  .trim()
  .min(1)
  .refine((t) => !t.includes("\0"));
const proof = text.refine((t) => t.length >= 2 && !/[\u0000-\u001f]/.test(t));
export const handover = ReturnDepositBody.strict().extend({
  date: actual,
  recipient: proof.refine((t) => t.length <= 200),
  reference: proof.refine((t) => t.length <= 300),
});
export const initial = (direction: string) =>
  direction === "entry" ? "received" : "dispatched";
export const open = (r: Receipt) =>
  r.status === initial(r.recordType) || r.status === "open";
export function reject(message: string, statusCode = 409): never {
  throw Object.assign(new Error(message), {
    statusCode,
    code: statusCode === 400 ? "INVALID_RECEIPT" : "RECEIPT_DISCREPANCY",
  });
}
export const newReceipt = CreateEntryExitBody.extend({
  recordedDate: actual,
  returnDate: date.nullish(),
  signedAt: actual.nullish(),
  referenceNumber: text,
  objectSummary: text,
  counterpartyName: text,
  reason: text,
  artworkId: id.nullish(),
  artworkIds: z.array(id).max(100).optional(),
}).refine((r) => {
  const sign = !!(
    r.signedAt ||
    r.signedByCounterparty?.trim() ||
    r.signedByStaff?.trim()
  );
  return (
    (r.status === undefined || r.status === initial(r.recordType)) &&
    (!r.artworkIds || new Set(r.artworkIds).size === r.artworkIds.length) &&
    (r.recordType !== "entry" ||
      ![
        "dispatch",
        "return_to_owner",
        "loan_out",
        "deaccession",
      ].includes(r.reason.toLowerCase())) &&
    (!r.returnDate || r.returnDate >= r.recordedDate) &&
    (!sign ||
      (r.signedAt &&
        r.signedAt >= r.recordedDate &&
        r.signedByStaff?.trim() &&
        r.signedByCounterparty?.trim())) &&
    (!r.createObjectRecord ||
      (r.recordType === "entry" && !r.artworkId && !r.artworkIds?.length))
  );
});
export function validateDates(r: Receipt) {
  if (
    !["entry", "exit"].includes(r.recordType) ||
    !actual.safeParse(r.recordedDate).success ||
    (r.signedAt &&
      (!actual.safeParse(r.signedAt).success || r.signedAt < r.recordedDate))
  )
    reject("Reconcile the original receipt dates and direction first.");
}
export const change = z
  .object({
    status: z
      .enum(["received", "dispatched", "returned", "acquired", "closed"])
      .optional(),
    returnDate: date.nullish(),
    notes: text.nullish(),
  })
  .strict()
  .refine((r) => Object.keys(r).length > 0);
export async function lockWorks(tx: Tx, ids: number[]) {
  const distinct = [...new Set(ids)];
  if (!distinct.length) return [];
  const works = await tx
    .select()
    .from(artworksTable)
    .where(inArray(artworksTable.id, distinct))
    .orderBy(asc(artworksTable.id))
    .for("update");
  if (distinct.length !== works.length || works.some((w) => w.deletedAt))
    reject("One or more receipt works are missing or archived.");
  return works;
}
export async function receiptWorks(tx: Tx, r: Receipt) {
  const links = await tx
    .select({ id: entryExitObjectsTable.artworkId })
    .from(entryExitObjectsTable)
    .where(eq(entryExitObjectsTable.entryExitId, r.id));
  let extra: number[] = [];
  if (r.artworkIdsJson) {
    try {
      extra = z.array(id).parse(JSON.parse(r.artworkIdsJson));
    } catch {
      reject(
        "Invalid legacy receipt membership. Review the original register.",
      );
    }
  }
  return lockWorks(tx, [
    ...(r.artworkId ? [r.artworkId] : []),
    ...extra,
    ...links.map((l) => l.id),
  ]);
}
export async function validateArrival(
  tx: Tx,
  r: z.infer<typeof newReceipt>,
  ids: number[],
) {
  if (!ids.length) {
    reject("Every receipt requires a linked work.", 400);
  }
  const works = await lockWorks(tx, ids);
  const events = [];
  for (const w of works) {
    if (r.recordType === "exit") {
      const conflict = await tx.execute(
        sql`SELECT 1 FROM entry_exits e WHERE e.record_type='exit' AND (e.status IN ('dispatched','open') OR e.reason='deaccession') AND (e.artwork_id=${w.id} OR e.artwork_ids_json::jsonb @> jsonb_build_array(${w.id}::int) OR EXISTS(SELECT FROM entry_exit_objects j WHERE j.entry_exit_id=e.id AND j.artwork_id=${w.id})) LIMIT 1`,
      );
      if (conflict.rows.length)
        reject("Existing dispatch or disposal must be reconciled first.");
    }
    if (r.recordType === "entry") {
      if (
        w.ownerReturn ||
        w.legalStatus === "deaccessioned" ||
        ["on_loan_out", "returned_to_lender", "deaccessioned"].includes(
          w.status,
        )
      )
        reject("Use the linked loan or return procedure first.");
      const hit = await tx.execute(
        sql`SELECT 1 FROM entry_exits e WHERE e.status IN ('open','received','dispatched') AND (e.artwork_id=${w.id} OR e.artwork_ids_json::jsonb @> jsonb_build_array(${w.id}::int) OR EXISTS(SELECT FROM entry_exit_objects j WHERE j.entry_exit_id=e.id AND j.artwork_id=${w.id})) LIMIT 1`,
      );
      if (hit.rows.length)
        reject("A custody receipt is already open for this work.");
      if (
        !["temporary_deposit", "permanent_collection"].includes(w.legalStatus)
      )
        reject("Use the corresponding loan or custody procedure.");
      if (w.legalStatus === "permanent_collection") {
        const arrival = await tx.execute(
          sql`SELECT 1 FROM movements m JOIN locations l ON l.id=m.from_location_id WHERE m.artwork_id=${w.id} AND m.to_location_id=${w.currentLocationId} AND m.moved_at=${r.recordedDate} AND l.location_type='transit' LIMIT 1`,
        );
        if (!arrival.rows.length)
          reject(
            "An owned object needs a corresponding inbound movement from transit.",
          );
      }
    } else if (r.reason === "deaccession") {
      const evidence = w.custodyRecord ? readDecision(w.custodyRecord) : null;
      if (
        !evidence?.handover ||
        evidence.method === "destruction" ||
        evidence.handover.date !== r.recordedDate
      )
        reject("A matching verified physical handover is required.");
      events.push({
        registerId: w.registerId,
        procedure: "disposal",
        date: r.recordedDate,
      });
    } else {
      if (!["dispatch", "conservation"].includes(r.reason))
        reject(
          "Use the loan or owner-return procedure. It issues its own receipt.",
        );
      const movement = await tx.execute<{ id: number }>(
        sql`SELECT m.id FROM movements m JOIN locations l ON l.id=m.to_location_id WHERE m.artwork_id=${w.id} AND m.moved_at=${r.recordedDate} AND m.to_location_id=${w.currentLocationId} AND l.location_type='transit' AND m.from_location_id IS NOT NULL ORDER BY m.id DESC LIMIT 1`,
      );
      if (!movement.rows[0])
        reject(
          "Record the physical movement to transit on the dispatch date first.",
        );
      events.push({
        registerId: w.registerId,
        procedure: "movement",
        id: movement.rows[0].id,
        date: r.recordedDate,
      });
    }
  }
  return events.length ? JSON.stringify(events) : null;
}
