import { claimsFor, effectiveActor } from "./rights-attribution";
import { createHash } from "node:crypto";
import type { Request } from "express";
import { eq, and, desc, isNull, sql } from "drizzle-orm";
import {
  db,
  artworksTable as works,
  mediaAssetsTable as media,
  publicationClearance as reviews,
  rightsHistoryTable as history,
  orgUsersTable as users,
} from "@workspace/db";
import { DecidePublicationBody } from "@workspace/api-zod";
import {
  APPROVED,
  REVOKED,
  REVIEW,
  IMAGES,
  DISPLAY,
  published,
  mayReview,
  nameRightsActor,
  refuse,
  type Tx,
} from "./publication-policy";
import { recordAuditEvent } from "./audit";
import { today } from "./calendar-date";
/** Decisions shown with a work. The evidence export holds every one. */
const SHOWN = 20;
async function read(tx: Tx, id: number) {
  const [art] = await tx
    .select({
      id: works.id,
      register: works.registerId,
      statement: works.rightsStatement,
      updated: works.updatedAt,
      image: works.imageUrl,
      published,
    })
    .from(works)
    .where(and(eq(works.id, id), isNull(works.deletedAt)))
    .for("update");
  if (!art) refuse("Artwork not found.", 404, "NOT_FOUND");
  const [row] = await tx
    .select()
    .from(reviews)
    .where(eq(reviews.artworkId, id));
  const [primary] = await tx
    .select({ id: media.id })
    .from(media)
    .where(
      and(
        eq(media.artworkId, id),
        sql`'/api/media/' || coalesce(${media.publicId},${media.id}::text) || '/display' = ${art.image}`,
      ),
    )
    .limit(1);
  // Row numbers can be reused after a recovery. The register number is not.
  const decisions = await tx
    .select()
    .from(history)
    .where(eq(history.registerId, art.register))
    .orderBy(desc(history.createdAt), desc(history.id))
    .limit(SHOWN);
  const added = await claimsFor(
    tx,
    decisions.map((past) => past.eventKey),
  );
  const revision = createHash("sha256")
    .update(JSON.stringify([art, row, primary]))
    .digest("hex");
  const status =
    row?.status === APPROVED && !art.published
      ? REVIEW
      : (row?.status ?? REVIEW);
  return {
    primary,
    view: {
      revision,
      status,
      statement: art.statement ?? "",
      published: art.published,
      hasImage: !!primary,
      holder: row?.holder,
      evidence: row?.evidence,
      channel: row?.channel,
      reviewer: row?.reviewer,
      reviewedAt: row?.reviewedAt.toISOString(),
      begins: row?.begins,
      expires: row?.expires,
      history: decisions.map((past) => {
        const kept = added.get(past.eventKey) ?? [];
        const who = effectiveActor(past, kept);
        return {
          id: past.id,
          decision: past.decision,
          reviewer: past.reviewer,
          actorKind: who.actorKind,
          actor: who.actor ?? undefined,
          reason: who.reason ?? undefined,
          claims: kept.length
            ? who.claims.map(({ actorKind, actor, reason }) => ({
                actorKind,
                actor: actor ?? undefined,
                reason: reason ?? undefined,
              }))
            : undefined,
          holder: past.holder,
          evidence: past.evidence,
          channel: past.channel,
          begins: past.begins,
          expires: past.expires,
          createdAt: past.createdAt.toISOString(),
          imported: past.sourceId !== null,
        };
      }),
    },
  };
}
export async function publicationReview(
  req: Request,
  id: number,
  write: boolean,
) {
  const op = req.operator;
  if (!op || !mayReview(op.user.role))
    refuse("Publication reviewer required.", 403, "FORBIDDEN");
  return db.transaction(async (tx) => {
    const [actor] = await tx
      .select()
      .from(users)
      .where(eq(users.id, op.user.id))
      .for("share");
    if (
      !actor ||
      actor.status !== "active" ||
      actor.mustChangePassword ||
      !mayReview(actor.role)
    )
      refuse("Publication reviewer required.", 403, "FORBIDDEN");
    const { view, primary } = await read(tx, id);
    if (!write) return view;
    const parsed = DecidePublicationBody.strict().safeParse(req.body);
    if (!parsed.success) refuse("Invalid clearance fields or dates.");
    const data = parsed.data;
    if (data.revision !== view.revision)
      refuse("Record changed. Review again.", 409, "STALE_REVIEW");
    await nameRightsActor(tx, req, null);
    const now = new Date(),
      approve = data.action === "approve";
    if (approve) {
      const { begins, expires, channel, purpose } = data;
      const holder = data.holder?.trim(),
        evidence = data.evidence?.trim(),
        current = today();
      if (
        !data.attested ||
        !holder ||
        !evidence ||
        evidence.length < 5 ||
        !channel ||
        purpose !== DISPLAY ||
        !begins ||
        !expires ||
        begins > current ||
        expires < current ||
        begins.startsWith("0000") ||
        !view.statement.trim()
      )
        refuse(
          "Confirm a current permission with copyright wording, holder, evidence, scope and valid dates.",
        );
      if (channel === IMAGES && !primary)
        refuse("A linked primary image is required.");
      const grant = {
        artworkId: id,
        reviewerId: actor.id,
        reviewer: actor.fullName,
        reviewedAt: now,
        status: APPROVED,
        channel,
        purpose,
        holder,
        evidence,
        begins,
        expires,
        mediaId: channel === IMAGES ? primary!.id : null,
        updatedAt: now,
        deletedAt: null,
      };
      await tx
        .insert(reviews)
        .values(grant)
        .onConflictDoUpdate({ target: reviews.artworkId, set: grant });
      await tx
        .update(works)
        .set({
          isPublished: true,
          rightsHolder: holder,
          rightsExpiryDate: expires,
          // A readable public address, kept once chosen. The number keeps it unique.
          publicSlug: sql`COALESCE(NULLIF(TRIM(${works.publicSlug}), ''), COALESCE(NULLIF(LEFT(TRIM(BOTH '-' FROM LOWER(REGEXP_REPLACE(${works.title}, '[^A-Za-z0-9]+', '-', 'g'))), 60), ''), 'work') || '-' || ${works.id})`,
          updatedAt: now,
        })
        .where(eq(works.id, id));
    } else {
      if (!view.reviewedAt) refuse("No decision to revoke.");
      await tx
        .update(reviews)
        .set({ status: REVOKED, updatedAt: now })
        .where(eq(reviews.artworkId, id));
      await tx
        .update(works)
        .set({ isPublished: false, updatedAt: now })
        .where(eq(works.id, id));
    }
    const result = (await read(tx, id)).view;
    if (approve && !result.published)
      refuse("This work is not eligible for publication.");
    await recordAuditEvent({
      req,
      tx,
      procedure: "Web Publishing & API",
      action: approve ? "APPROVE_PUBLICATION" : "REVOKE_PUBLICATION",
      entityType: "artwork",
      entityId: id,
      summary: approve ? "Approved public display." : "Revoked public display.",
      details: {
        channel: result.channel,
        begins: result.begins,
        expires: result.expires,
        revision: result.revision,
      },
    });
    return result;
  });
}
