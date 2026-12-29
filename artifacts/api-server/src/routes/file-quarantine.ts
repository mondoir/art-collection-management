import { Router, type IRouter } from "express";
import {
  ListQuarantinedFilesQueryParams,
  ListQuarantinedFilesResponse,
  ApproveFileRemovalBody,
} from "@workspace/api-zod";
import { requirePermission } from "../lib/auth";
import { createRateLimiter } from "../lib/rate-limit";
import { quarantinePage, removeQuarantinedFile } from "../lib/file-quarantine";

const router: IRouter = Router();
const endpoint = "/system/file-quarantine";
const admin = requirePermission("canManageSettings");
const limiter = createRateLimiter({
  label: "file-review",
  windowMs: 60_000,
  max: 30,
});
router.get(endpoint, admin, limiter, async (req, res) => {
  const params = ListQuarantinedFilesQueryParams.strict().safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: "Invalid page." });
    return;
  }
  res
    .set("Cache-Control", "no-store")
    .json(
      ListQuarantinedFilesResponse.parse(
        await quarantinePage(params.data.after),
      ),
    );
});
router.post(endpoint, admin, limiter, async (req, res) => {
  const approval = ApproveFileRemovalBody.strict().safeParse(req.body);
  if (!approval.success) {
    res.status(400).json({ error: "Invalid removal confirmation." });
    return;
  }
  if (
    !(await removeQuarantinedFile(req, approval.data.id, approval.data.digest))
  ) {
    res
      .status(409)
      .json({
        error:
          "Check administrator access, live references, the 30-day hold and the independent recovery copy.",
      });
    return;
  }
  res.status(204).end();
});
export default router;
