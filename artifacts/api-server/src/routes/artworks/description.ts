// Alternative titles, edition, measurements and the fixed rights statement.
import { Router, type IRouter } from "express";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, artworkDescriptionsTable, artworksTable } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { invalidateReview } from "../../lib/publication-policy";
import { identifier } from "../../lib/receipt-review";
import { isRightsUri } from "../../../../../lib/rights-statements.mjs";

const router: IRouter = Router();
const descriptionRefused = (statusCode: number, code: string, message: string) => Object.assign(new Error(message), { statusCode, code });
type Row = typeof artworkDescriptionsTable.$inferSelect;

const view = (row?: Row) => ({
  rightsUri: row?.rightsUri ?? null, alternativeTitles: row?.alternativeTitles ?? [], editionState: row?.editionState ?? null,
  heightCm: row?.heightCm ?? null, widthCm: row?.widthCm ?? null, depthCm: row?.depthCm ?? null,
  updatedAt: row?.updatedAt.toISOString() ?? null,
});

function text(value: unknown, limit: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > limit) throw descriptionRefused(400, "VALIDATION_ERROR", "A field is too long or is not text.");
  return value.normalize("NFC").trim() || null;
}

/** Centimetres with at most two decimals, kept exactly as written. */
function measure(value: unknown): string | null {
  const written = text(value, 20);
  if (written === null) return null;
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(written) || Number(written) <= 0)
    throw descriptionRefused(400, "VALIDATION_ERROR", "Enter measurements in centimetres, above zero, with at most two decimals.");
  return written;
}

function fields(body: Record<string, unknown>) {
  const titles = body["alternativeTitles"] ?? [];
  if (!Array.isArray(titles) || titles.length > 20) throw descriptionRefused(400, "VALIDATION_ERROR", "Enter at most 20 other titles.");
  const rightsUri = text(body["rightsUri"], 200);
  if (rightsUri && !isRightsUri(rightsUri)) throw descriptionRefused(400, "VALIDATION_ERROR", "Choose a rights statement from the list.");
  return {
    rightsUri, alternativeTitles: [...new Set(titles.map((title) => text(title, 500)).filter((title): title is string => !!title))],
    editionState: text(body["editionState"], 200), heightCm: measure(body["heightCm"]), widthCm: measure(body["widthCm"]), depthCm: measure(body["depthCm"]),
  };
}

router.get("/artworks/:id/description", async (req, res) => {
  const [row] = await db.select().from(artworkDescriptionsTable).where(eq(artworkDescriptionsTable.artworkId, identifier(req.params["id"])));
  res.json(view(row));
});

router.put("/artworks/:id/description", requirePermission("canMutateCatalogue"), async (req, res) => {
  const artworkId = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const next = fields(body);
  const saved = await db.transaction(async (tx) => {
    // The work is locked first, as every change to a work does.
    const [work] = await tx.select({ id: artworksTable.id }).from(artworksTable).where(and(eq(artworksTable.id, artworkId), isNull(artworksTable.deletedAt))).for("update");
    if (!work) throw descriptionRefused(404, "NOT_FOUND", "Artwork record not found.");
    const [before] = await tx.select().from(artworkDescriptionsTable).where(eq(artworkDescriptionsTable.artworkId, artworkId));
    if (body["expectedUpdatedAt"] === undefined) throw descriptionRefused(428, "REVISION_REQUIRED", "Send the version of the record you are editing.");
    if (body["expectedUpdatedAt"] !== (before?.updatedAt.toISOString() ?? null))
      throw descriptionRefused(409, "STALE_RECORD", "Someone else changed this record. Load it again before saving.");
    // What may be shown to the public under a permission is reviewed again when its rights change.
    if (next.rightsUri !== (before?.rightsUri ?? null)) {
      await invalidateReview(tx, [artworkId], req, "record_changed");
      await tx.update(artworksTable).set({ isPublished: false, updatedAt: new Date() }).where(and(eq(artworksTable.id, artworkId), sql`${artworksTable.isPublished}`));
    }
    const values = { ...next, updatedAt: new Date() };
    const [row] = await tx.insert(artworkDescriptionsTable).values({ artworkId, ...values })
      .onConflictDoUpdate({ target: artworkDescriptionsTable.artworkId, set: values }).returning();
    await recordAuditEvent({ req, tx, procedure: "Cataloguing", action: "UPDATE_DESCRIPTION", entityType: "artwork", entityId: artworkId, summary: "Updated the standard description.", details: { before: view(before), after: view(row) } });
    return row!;
  });
  res.json(view(saved));
});

export default router;
