import { Router, type IRouter } from "express";
import {
  ListPermanentRegisterQueryParams,
  ListPermanentRegisterResponse,
} from "@workspace/api-zod";
import { registerPage } from "../lib/register-query";
import { requirePermission } from "../lib/auth";
import { createRateLimiter } from "../lib/rate-limit";

const router: IRouter = Router();
const limiter = createRateLimiter({
  label: "permanent-register",
  max: 60,
  windowMs: 60000,
});
router.get(
  "/system/permanent-register",
  requirePermission("canManageSettings"),
  limiter,
  async (req, res) => {
    const query = ListPermanentRegisterQueryParams.strict().safeParse(
      req.query,
    );
    if (!query.success || query.data.number?.includes("\0")) {
      res.status(400).json({ error: "Invalid register search." });
      return;
    }
    res
      .set("Cache-Control", "no-store")
      .json(
        ListPermanentRegisterResponse.parse(await registerPage(query.data)),
      );
  },
);
export default router;
