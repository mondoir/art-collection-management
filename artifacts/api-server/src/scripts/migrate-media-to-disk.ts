import path from "node:path";
import { pool } from "@workspace/db";
import { logger } from "../lib/logger";

async function migrateAll() {
  // Preserve the historical command's repository-root default before loading storage.
  process.env.MONDOIR_CM_DATA_DIR ||= path.resolve(
    process.cwd(),
    "artifacts/api-server/data",
  );
  const { withFileLock } = await import("../lib/file-publication");
  const { reconcileFiles } = await import("../lib/file-reconciliation");
  const { migrateLegacyMediaAndDocsOnStartup } =
    await import("../lib/media-migrator");
  await withFileLock(async () => {
    await reconcileFiles();
    await migrateLegacyMediaAndDocsOnStartup(true);
  });
}
migrateAll()
  .catch((err) => {
    logger.error({ err }, "Media migration failed");
    process.exitCode = 1;
  })
  .finally(() => pool.end());
