import type { Request } from "express";
import {active,projections,utcDate} from "./effective-records";
import {
  artworksTable as works,
  publicationClearance as reviews,
  db,
} from "@workspace/db";
import { and, eq, getTableColumns, inArray, sql } from "drizzle-orm";
export const APPROVED = "approved",
  REVOKED = "revoked",
  REVIEW = "review",
  IMAGES = "catalogue_and_image",
  CATALOGUE = "catalogue",
  DISPLAY = "public_display";
export const mayReview = (role?: string) =>
  role === "super_admin" || role === "registrar";
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Why a rights event happened, when it was not a decision on the review screen. */
export type RightsReason =
  | "record_changed"
  | "unpublished"
  | "image_replaced"
  | "returned"
  | "archived"
  | "deaccessioned"
  | "recovery";
/**
 * Name who causes the rights events of this transaction. The database writes
 * them, on every path, and forgets the name when the transaction ends. Without
 * a signed-in operator the change is the work of the system, not of a person.
 */
export async function nameRightsActor(
  tx: Tx,
  req: Request | undefined,
  reason: RightsReason | null,
) {
  const user = req?.operator?.user;
  const who = user
    ? { kind: "user", id: user.id, name: user.fullName, reason }
    : { kind: "system", reason };
  await tx.execute(
    sql`SELECT set_config('mondoir.rights_actor',${JSON.stringify(who)},true)`,
  );
}
/**
 * End the permission in force for these works. Every procedure that ends a
 * display calls this before it changes the works: the database then records one
 * event with its actor, and the permission does not return with the work. A
 * permission that was revoked, or never given, has nothing left to end.
 */
export async function invalidateReview(
  tx: Tx,
  ids: number[],
  req: Request,
  reason: RightsReason,
) {
  await nameRightsActor(tx, req, reason);
  await tx
    .update(reviews)
    .set({ status: REVIEW, updatedAt: new Date() })
    .where(and(inArray(reviews.artworkId, ids), eq(reviews.status, APPROVED)));
}
// Qualify correlated columns explicitly: Drizzle removes table qualifiers in one-table projections.
const grant = sql`FROM ${reviews} r WHERE r.artwork_id="artworks".id
 AND r.status=${APPROVED} AND r.deleted_at IS NULL AND r.purpose=${DISPLAY}
 AND r.channel IN (${CATALOGUE},${IMAGES}) AND r.reviewer_id>0 AND btrim(r.reviewer)<>''
 AND btrim(r.holder)<>'' AND length(btrim(r.evidence))>=5
 AND r.holder="artworks".rights_holder AND to_char(r.expires,'YYYY-MM-DD')="artworks".rights_expiry_date
 AND ${utcDate} BETWEEN r.begins AND r.expires`;
export const published = sql<boolean>`("artworks".is_published AND ${active} AND EXISTS (SELECT 1 ${grant}))`;
export const catalogueColumns = {
  ...getTableColumns(works),
  ...projections,
  isPublished: published.as("effective_publication"),
};
export const publicColumns = {
  ...catalogueColumns,
  approvedMedia: sql<
    number | null
  >`(SELECT r.media_id ${grant} AND r.channel=${IMAGES})`.as("approved_media"),
};
export function refuse(
  message: string,
  statusCode = 400,
  code = "RIGHTS_NOT_CLEARED",
): never {
  throw Object.assign(Error(message), { statusCode, code });
}
