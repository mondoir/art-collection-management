import { invalidateReview } from "./publication-policy";
import {
  db,
  artworksTable as works,
  entryExitsTable as receipts,
  entryExitObjectsTable as links,
} from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import type { Request } from "express";
import {
  type Receipt,
  type Work,
  type Tx,
  open,
  receiptWorks,
  validateDates,
  reject,
  handover,
  today,
} from "./receipt-policy";
import { recordAuditEvent } from "./audit";
import { requireClearCustody } from "./disposal";

type Match = {
  description: string;
  outcome?: "acquired" | "returned" | "closed";
  date?: string;
  canReturn?: boolean;
};
async function match(tx: Tx, r: Receipt, w: Work): Promise<Match> {
  if (!open(r)) return { description: "Sealed document" };
  if (r.sourceLoanId)
    return { description: "Complete the linked loan procedure." };
  if (w.ownerReturn) {
    const event = handover.parse(JSON.parse(w.ownerReturn));
    if (
      event.receiptKey === r.receiptKey &&
      event.registerId === w.registerId &&
      w.status === "returned_to_owner"
    )
      return {
        outcome: "returned",
        date: event.date,
        description: "Verified return to owner",
      };
    return { description: "Owner return belongs to another receipt." };
  }
  if (r.recordType === "entry") {
    const acq = await tx.execute<{
      proposal_number: string;
      title_transfer_date: string;
    }>(
      sql`SELECT proposal_number,title_transfer_date FROM acquisitions WHERE entry_exit_id=${r.id} AND artwork_id=${w.id} AND status='accessioned' AND title_transfer_date BETWEEN ${r.recordedDate} AND ${today()} ORDER BY id DESC LIMIT 1`,
    );
    const row = acq.rows[0];
    if (
      row &&
      w.accessionNumber &&
      w.legalStatus === "permanent_collection" &&
      z.iso.date().safeParse(row.title_transfer_date).success
    )
      return {
        description: `Accession: ${row.proposal_number}`,
        outcome: "acquired",
        date: row.title_transfer_date,
      };
    if (w.legalStatus === "temporary_deposit" && !w.accessionNumber) {
      const pending = await tx.execute(
        sql`SELECT 1 FROM acquisitions WHERE artwork_id=${w.id} AND status<>'rejected' LIMIT 1`,
      );
      if (pending.rows.length)
        return {
          description: "Resolve the acquisition proposal in Governance.",
        };
      return {
        description: "Needs a verified owner return or formal acquisition.",
        canReturn: true,
      };
    }
    const inbound = await tx.execute<{ id: number }>(
      sql`SELECT m.id FROM movements m JOIN locations l ON l.id=m.from_location_id WHERE m.artwork_id=${w.id} AND m.to_location_id=${w.currentLocationId} AND m.moved_at=${r.recordedDate} AND l.location_type='transit' LIMIT 1`,
    );
    if (inbound.rows[0])
      return {
        description: `Inbound movement ${inbound.rows[0].id}`,
        outcome: "closed",
        date: r.recordedDate,
      };
  } else if (r.procedureEvidence) {
    const event = z
      .array(z.object({ registerId: z.uuid(), id: z.int().optional() }))
      .parse(JSON.parse(r.procedureEvidence))
      .find((e) => e.registerId === w.registerId);
    if (event?.id) {
      const move = await tx.execute<{ id: number; moved_at: string }>(
        sql`SELECT b.id,b.moved_at FROM movements a JOIN movements b ON a.artwork_id=b.artwork_id AND b.from_location_id=a.to_location_id AND b.to_location_id=a.from_location_id AND (b.moved_at,b.id)>(a.moved_at,a.id) WHERE a.id=${event.id} AND a.artwork_id=${w.id} AND a.moved_at=${r.recordedDate} AND b.to_location_id=${w.currentLocationId} AND b.moved_at<=${today()} ORDER BY b.moved_at,b.id LIMIT 1`,
      );
      if (move.rows[0])
        return {
          description: `Return movement ${move.rows[0].id}`,
          outcome: "returned",
          date: move.rows[0].moved_at,
        };
    }
  }
  return {
    description: "No matching procedure. Reconcile with the registrar.",
  };
}
export async function inspectReceipt(tx: Tx, r: Receipt, locked?: Work[]) {
  const targets = locked ?? (await receiptWorks(tx, r));
  const items = [];
  for (const w of targets) {
    const result = await match(tx, r, w);
    items.push({
      id: w.id,
      registerId: w.registerId,
      title: w.title,
      canReturn: false,
      ...result,
    });
  }
  const complete =
    items.length > 0 &&
    items.every((i) => i.outcome && i.date && i.date >= r.recordedDate);
  const outcome = complete
    ? new Set(items.map((i) => i.outcome)).size === 1
      ? items[0]!.outcome
      : "closed"
    : undefined;
  const date = complete
    ? items
        .map((i) => i.date!)
        .sort()
        .at(-1)
    : undefined;
  const message = !open(r)
    ? "This receipt is sealed."
    : !items.length
      ? "Discrepancy: no linked work. Reconcile the original documentation."
      : outcome
        ? "Every work has matching evidence."
        : "Closure blocked: verify the procedure for each work.";
  return { receiptKey: r.receiptKey, message, items, outcome, date };
}
export async function receiptEvidence(
  id: number,
  req: Request,
  input?: z.infer<typeof handover>,
) {
  return db.transaction(async (tx) => {
    const [r] = await tx
      .select()
      .from(receipts)
      .where(eq(receipts.id, id))
      .for("update");
    if (!r) reject("Receipt not found.", 404);
    validateDates(r);
    if (!input) return inspectReceipt(tx, r);
    if (
      r.receiptKey !== input.receiptKey ||
      r.recordType !== "entry" ||
      !open(r) ||
      r.sourceLoanId
    )
      reject("This receipt cannot authorize an owner return.");
    if (input.date < (r.signedAt ?? r.recordedDate))
      reject("Return predates receipt.", 400);
    const targets = await receiptWorks(tx, r);
    const w = targets.find((work) => work.registerId === input.registerId);
    if (
      !w ||
      w.accessionNumber ||
      w.legalStatus !== "temporary_deposit" ||
      w.ownerReturn
    )
      reject("Not an outstanding temporary deposit.");
    await requireClearCustody(tx, w, r.id);
    const active = await tx.execute(
      sql`SELECT id FROM acquisitions WHERE artwork_id=${w.id} AND status<>'rejected' UNION ALL SELECT id FROM movements WHERE artwork_id=${w.id} AND moved_at>${input.date} LIMIT 1`,
    );
    if (active.rows.length)
      reject("Resolve open acquisition proposals or later movements first.");
    await invalidateReview(tx, [w.id], req, "returned");
    const [returned] = await tx
      .update(works)
      .set({
        ownerReturn: JSON.stringify(input),
        status: "returned_to_owner",
        currentLocationId: null,
        isPublished: false,
        updatedAt: new Date(),
      })
      .where(eq(works.id, w.id))
      .returning();
    const [exit] = await tx
      .insert(receipts)
      .values({
        referenceNumber: `X-${r.receiptKey}-${w.id}`,
        recordType: "exit",
        status: "returned",
        artworkId: w.id,
        objectSummary: w.title,
        counterpartyName: input.recipient,
        recordedDate: input.date,
        returnDate: input.date,
        authorizedBy: req.operator!.user.fullName,
        reason: "return_to_owner",
        signedAt: input.date,
        signedByStaff: req.operator!.user.fullName,
        signedByCounterparty: input.recipient,
        notes: input.reference,
        procedureEvidence: JSON.stringify([
          {
            procedure: "return",
            receiptKey: r.receiptKey,
            registerId: w.registerId,
            date: input.date,
          },
        ]),
      })
      .returning();
    await tx.insert(links).values({ entryExitId: exit!.id, artworkId: w.id });
    await recordAuditEvent({
      tx,
      req,
      procedure: "Object Exit",
      action: "RETURN_DEPOSIT",
      entityType: "entry_exit",
      entityId: r.id,
      summary: `Verified deposit return for ${w.objectNumber}.`,
      details: {
        exitId: exit!.id,
        artworkId: w.id,
        previousLocationId: w.currentLocationId,
        reference: input.reference,
      },
    });
    return inspectReceipt(
      tx,
      r,
      targets.map((item) => (item.id === w.id ? returned! : item)),
    );
  });
}
