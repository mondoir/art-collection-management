import { Router, type IRouter } from "express";
import {
  GetDisposalCustodyParams,
  GetDisposalCustodyResponse,
} from "@workspace/api-zod";
import { requirePermission } from "../lib/auth";
import { createRateLimiter } from "../lib/rate-limit";
import { custody, evidence } from "../lib/disposal";
const router: IRouter = Router();
const endpoint = "/artworks/:id/custody";
const limiter = createRateLimiter({
  label: "custody",
  max: 60,
  windowMs: 60000,
});
router
  .route(endpoint)
  .all(limiter)
  .get(async (req, res) => {
    const params = GetDisposalCustodyParams.safeParse({
      id: Number(req.params.id),
    });
    if (!params.success) {
      res.status(400).json({ error: "Invalid artwork." });
      return;
    }
    res
      .set("Cache-Control", "no-store")
      .json(
        GetDisposalCustodyResponse.parse(await custody(params.data.id, req)),
      );
  })
  .post(requirePermission("canMutateCatalogue"), async (req, res) => {
    if (!["super_admin", "registrar"].includes(req.operator?.user.role ?? "")) {
      res.status(403).json({ error: "Registrar authority required." });
      return;
    }
    const params = GetDisposalCustodyParams.safeParse({
      id: Number(req.params.id),
    });
    const data = evidence.safeParse(req.body);
    if (!params.success || !data.success) {
      res
        .status(400)
        .json({
          error:
            "Provide a valid non-future date, verifier and document reference.",
        });
      return;
    }
    res.json(
      GetDisposalCustodyResponse.parse(
        await custody(params.data.id, req, data.data),
      ),
    );
  });
export default router;
