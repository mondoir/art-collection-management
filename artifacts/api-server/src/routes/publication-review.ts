import { Router, type RequestHandler, type IRouter } from "express";
import { publicationReview } from "../lib/publication-review";
const router: IRouter = Router();
const handle: RequestHandler = async (req, res, next) => {
  try {
    const raw = String(req.params.id),
      id = Number(raw);
    if (
      !/^[1-9]\d*$/.test(raw) ||
      !Number.isSafeInteger(id) ||
      id > 2147483647
    ) {
      res.status(400).json({ error: "Invalid artwork ID." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json(await publicationReview(req, id, req.method === "POST"));
  } catch (e) {
    next(e);
  }
};
router.route("/artworks/:id/clearance").get(handle).post(handle);
export default router;
