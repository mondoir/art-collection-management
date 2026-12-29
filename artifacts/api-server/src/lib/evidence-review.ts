// A registrar decides which arrival a record belongs to, where that could not be
// told from the record itself. Each decision is made once and audited.
import type { Request } from "express";
import { sql } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import { db } from "@workspace/db";
import { recordAuditEvent } from "./audit";

const flagged = sql`
  SELECT 'movement' AS kind, id, artwork_id, left(moved_at, 10) AS date, reason AS note FROM movements WHERE receipt_review = 'ambiguous'
  UNION ALL
  SELECT 'condition', id, artwork_id, inspection_date, summary FROM condition_reports WHERE receipt_review = 'ambiguous'`;
export type ReviewItem = {
  kind: "movement" | "condition";
  id: number;
  artworkId: number;
  title: string;
  date: string;
  note: string;
  receipts: { id: number; reference: string; date: string }[];
};

export async function evidenceToReview(offset: number, limit: number) {
  const count = await db.execute<{ total: number }>(sql`SELECT count(*)::int AS total FROM (${flagged}) f`);
  const { rows } = await db.execute<ReviewItem>(sql`
    SELECT f.kind, f.id, f.artwork_id AS "artworkId", w.title, f.date, f.note,
      coalesce((SELECT json_agg(json_build_object('id', e.id, 'reference', e.reference_number, 'date', e.recorded_date) ORDER BY e.id)
        FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
        WHERE j.artwork_id = f.artwork_id AND e.record_type = 'entry'), '[]') AS receipts
    FROM (${flagged}) f JOIN artworks w ON w.id = f.artwork_id
    ORDER BY f.date, f.kind, f.id LIMIT ${limit} OFFSET ${offset}`);
  return { total: count.rows[0]!.total, items: rows };
}

const decision = z.object({ kind: z.enum(["movement", "condition"]), id: z.number().int().positive(), receiptId: z.number().int().positive().nullable() });
const refuse = (statusCode: number, code: string, message: string) => Object.assign(new Error(message), { statusCode, code });

export async function reviewEvidence(req: Request) {
  const body = decision.safeParse(req.body);
  if (!body.success) throw refuse(400, "VALIDATION_ERROR", "Name the record and the receipt it belongs to, or none.");
  const { kind, id, receiptId } = body.data;
  const table = kind === "movement" ? sql`movements` : sql`condition_reports`;
  await db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ artworkId: number }>(sql`SELECT artwork_id AS "artworkId" FROM ${table} WHERE id = ${id} AND receipt_review = 'ambiguous' FOR UPDATE`);
    if (!rows[0]) throw refuse(409, "ALREADY_REVIEWED", "This record no longer needs a decision.");
    if (receiptId !== null) {
      const member = await tx.execute(sql`SELECT 1 FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
        WHERE e.id = ${receiptId} AND e.record_type = 'entry' AND j.artwork_id = ${rows[0].artworkId}`);
      if (!member.rows.length) throw refuse(409, "RECEIPT_MISMATCH", "That entry receipt does not list this object.");
    }
    await tx.execute(sql`UPDATE ${table} SET receipt_id = ${receiptId}, receipt_review = NULL WHERE id = ${id}`);
    await recordAuditEvent({
      req, tx, procedure: "Object Entry", action: "RECEIPT_EVIDENCE_REVIEWED", entityType: kind, entityId: id,
      summary: receiptId === null ? `Record ${kind} #${id} belongs to no arrival.` : `Record ${kind} #${id} assigned to entry receipt #${receiptId}.`,
    });
  });
}
