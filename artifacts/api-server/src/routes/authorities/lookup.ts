import { Router, type IRouter } from "express";
import { requirePermission } from "../../lib/auth";
import { authorityRefused } from "../../lib/authority";
import { gettySearch, type GettyKind } from "../../lib/getty";
import { logger } from "../../lib/logger";
import { createRateLimiter } from "../../lib/rate-limit";
import { ensureSettingsRow } from "../settings";
import { AUTHORITY_KINDS, type AuthorityKind } from "../../../../../lib/authority-roles.mjs";

const router: IRouter = Router();
const lookups = createRateLimiter({ label: "vocabulary lookup", max: 60, windowMs: 5 * 60_000 });

router.get("/authority-lookup", requirePermission("canMutateCatalogue"), lookups, async (req, res) => {
  if (!(await ensureSettingsRow()).vocabularyLookup) throw authorityRefused(409, "LOOKUP_OFF", "Getty lookup is turned off.");
  const kind = String(req.query["kind"]) as AuthorityKind;
  const query = String(req.query["q"] ?? "").trim();
  if (!AUTHORITY_KINDS.includes(kind) || kind === "series" || query.length < 2 || query.length > 200) throw authorityRefused(400, "VALIDATION_ERROR", "Enter a name to look up.");
  try {
    res.json(await gettySearch(kind as GettyKind, query));
  } catch (error) {
    logger.warn({ err: error }, "Getty lookup failed");
    throw authorityRefused(502, "LOOKUP_UNAVAILABLE", "The Getty service could not be reached. Try again later.");
  }
});

export default router;
