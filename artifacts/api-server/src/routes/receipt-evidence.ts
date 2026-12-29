import { Router, type IRouter } from "express";
import {
  GetReceiptEvidenceParams,
  GetReceiptEvidenceResponse,
} from "@workspace/api-zod";
import { createRateLimiter } from "../lib/rate-limit";
import { requirePermission } from "../lib/auth";
import { receiptEvidence } from "../lib/receipt-evidence";
import { handover, reject } from "../lib/receipt-policy";
const router: IRouter = Router();
const limit = createRateLimiter({
  label: "receipt-evidence",
  max: 60,
  windowMs: 60000,
});
router
  .route("/entry-exits/:id/evidence")
  .all(limit)
  .get(async (req, res) => {
    const parsed = GetReceiptEvidenceParams.safeParse({
      id: Number(req.params.id),
    });
    if (!parsed.success) reject("Invalid receipt number.", 400);
    res
      .set("Cache-Control", "no-store")
      .json(
        GetReceiptEvidenceResponse.parse(
          await receiptEvidence(parsed.data.id, req),
        ),
      );
  })
  .post(requirePermission("canMutateCatalogue"), async (req, res) => {
    if (!["super_admin", "registrar"].includes(req.operator?.user.role ?? ""))
      reject("Registrar authority required.", 403);
    const parsed = GetReceiptEvidenceParams.safeParse({
      id: Number(req.params.id),
    });
    const input = handover.safeParse(req.body);
    if (!parsed.success || !input.success)
      reject(
        "Provide the work, actual date, recipient and signed receipt reference.",
        400,
      );
    res.json(
      GetReceiptEvidenceResponse.parse(
        await receiptEvidence(parsed.data.id, req, input.data),
      ),
    );
  });
export default router;
