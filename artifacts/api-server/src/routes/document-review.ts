import { Router, type IRouter } from "express";
import { ListVaultQueryParams, ReviewVaultBody } from "@workspace/api-zod";
import { db, documentAssetsTable as docs } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { checkUpload, vault, documentPath } from "../lib/document-policy";
import { requirePermission } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
const router: IRouter = Router();
router.get("/documents", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const parsed = ListVaultQueryParams.strict().safeParse(req.query);
  if (
    !parsed.success ||
    Number(parsed.data.artworkId) > 2147483647 ||
    Number(parsed.data.after) > 2147483647
  ) {
    res.status(400).json({ error: "Invalid document search." });
    return;
  }
  res.json(await vault(req, parsed.data));
});
router.post(
  "/documents/:id/review",
  requirePermission("canManageSettings"),
  async (req, res) => {
    const id = String(req.params.id);
    const parsed = ReviewVaultBody.strict().safeParse(req.body);
    if (
      !parsed.success ||
      parsed.data.artworkId > 2147483647 ||
      !documentPath.test(`/api/documents/${id}`)
    ) {
      res.status(400).json({ error: "Invalid classification." });
      return;
    }
    const { documentType, artworkId } = parsed.data;
    await checkUpload(req, documentType, artworkId);
    const changed = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(docs)
        .set({ documentType, artworkId, reviewed: true })
        .where(and(eq(docs.publicId, id), eq(docs.reviewed, false)))
        .returning({ id: docs.id });
      if (!row) return false;
      await recordAuditEvent({
        req,
        tx,
        procedure: "Digital Asset Management",
        action: "CLASSIFY_PDF",
        entityType: "document",
        entityId: row.id,
        summary: `Classified as ${documentType} for artwork ${artworkId}.`,
      });
      return true;
    });
    if (!changed) {
      res.status(409).json({ error: "No pending review." });
      return;
    }
    res.sendStatus(204);
  },
);
export default router;
