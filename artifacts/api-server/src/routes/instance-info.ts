import { Router, type IRouter } from "express";
import { db, orgSettingsTable } from "@workspace/db";
import { exportCollection } from "../lib/collection-export";
import { APP_VERSION } from "../lib/version";
import { requirePermission } from "../lib/auth";
import { requireRecentPassword } from "../lib/recent-password";

const router: IRouter = Router();
export const systemExportRouter: IRouter = Router();

router.get("/instance-info", async (req, res, next) => {
  try {
    let organizationName = "Self-Hosted Collection";
    if (req.operator) {
      const [settingsRow] = await db
        .select({ organizationName: orgSettingsTable.organizationName })
        .from(orgSettingsTable)
        .limit(1);
      if (settingsRow?.organizationName) {
        organizationName = settingsRow.organizationName;
      }
    }
    res.json({
      appVersion: APP_VERSION,
      edition: "Self-Hosted (Elastic License 2.0)",
      organizationName,
      serverMode: "self_hosted",
    });
  } catch (err) {
    next(err);
  }
});

systemExportRouter.get(
  "/system/export",
  requirePermission("canManageSettings"),
  requireRecentPassword,
  exportCollection,
);

export default router;
