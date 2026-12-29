import { Router, type IRouter } from "express";
import { requirePermission } from "../lib/auth";
import { createRateLimiter } from "../lib/rate-limit";
import { correction, currencyReview } from "../lib/currency-repair";
const router: IRouter = Router();
const minute = 60000;
router
  .route("/settings/currency-repair")
  .all(requirePermission("canManageSettings"))
  .get(
    createRateLimiter({ label: "currency-review", max: 30, windowMs: minute }),
    async (req, res) => {
      res.set("Cache-Control", "no-store").json(await currencyReview(req));
    },
  )
  .post(
    createRateLimiter({
      label: "currency-repair",
      max: 5,
      windowMs: 15 * minute,
    }),
    async (req, res) => {
      const input = correction.safeParse(req.body);
      if (!input.success) {
        res
          .status(400)
          .json({
            error:
              "Provide the current review, valid currency, reason, password and confirmation.",
          });
        return;
      }
      res
        .set("Cache-Control", "no-store")
        .json(await currencyReview(req, input.data));
    },
  );
export default router;
