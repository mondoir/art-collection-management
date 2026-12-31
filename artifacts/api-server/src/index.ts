import { resetOffline, LockoutActive } from "./lib/offline-admin";
import { resetNetworkOffline } from "./lib/offline-network";
import { withFileLock } from "./lib/file-publication";
import { reconcileFiles } from "./lib/file-reconciliation";
import { reconcileBackups } from "./lib/backup-publication";
import { reconcileRestore } from "./lib/maintenance-recovery";
import { correctSharedLoanLocations } from "./lib/borrower-location";
import { db, pool, runVersionedMigrations, withCollection } from "@workspace/db";
import app from "./app";
import { assertRequiredRuntimeSecrets } from "./lib/auth";
import { logger } from "./lib/logger";
import { seedDatabaseIfEmpty } from "./lib/seed";
import { migrateLegacyMediaAndDocsOnStartup } from "./lib/media-migrator";
import { startBackupScheduler } from "./lib/backup-engine";
import { startNotificationScheduler } from "./lib/notifications";
import { ensureSecretKey } from "./lib/secret-box";
import { initFirstBootSetupToken } from "./routes/users";

assertRequiredRuntimeSecrets();

const rawPort = process.env["PORT"] || process.env["MONDOIR_CM_PORT"] || "8080";
const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Unset listens on every interface, which the container's port mapping relies on.
// Without Docker, set 127.0.0.1 to keep the server behind a local proxy.
const bindAddress = process.env["MONDOIR_CM_BIND_ADDRESS"]?.trim() || undefined;

// transferDeadline ends stalled uploads. This is the ceiling for a whole one:
// the largest archive on a slow office connection.
const CONNECTIONS = {
  headersTimeout: 30_000,
  requestTimeout: 30 * 60_000,
  maxConnections: 1_024,
};
const shouldSeed =
  process.env["NODE_ENV"] !== "production" ||
  process.env["MONDOIR_CM_SEED_DEMO"] === "true";

if (process.argv[2] === "reset-network") {
  try {
    await resetNetworkOffline();
    console.info("Network restriction removed. Sign-in still requires a password.");
  } catch {
    console.error("Reset failed. Check the database connection and state.");
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
} else if (process.argv[2] === "reset-admin") {
  try {
    await resetOffline();
    console.info(
      "Administrator must sign in and change the temporary password.",
    );
  } catch (error) {
    console.error(
      error instanceof LockoutActive
        ? "Lockout active. Wait until it expires."
        : "Reset refused. Check account, input and database state.",
    );
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
} else {
  const boot = runVersionedMigrations()
    .then((applied) => {
      if (applied.length > 0) {
        logger.info({ applied }, "Applied versioned database migrations");
      }
      return reconcileRestore();
    })
    .then(() =>
      withCollection(async () => {
        await reconcileBackups();
        await withFileLock(async () => {
          await reconcileFiles();
          await migrateLegacyMediaAndDocsOnStartup();
        });
        if (shouldSeed) await seedDatabaseIfEmpty();
        const corrected = await db.transaction(correctSharedLoanLocations);
        if (corrected) logger.warn({ corrected }, "Corrected works recorded at another borrower's location");
        await initFirstBootSetupToken();
      }),
    );

  void boot
    .then(() => {
      const onListening = (err?: Error) => {
        if (err) {
          logger.error({ err }, "Error listening on port");
          process.exit(1);
        }

        logger.info({ port, bindAddress: bindAddress ?? "all interfaces" }, "Mondoir Collection Manager API listening");
        startBackupScheduler();
        startNotificationScheduler();
        // Credentials entered later need it. A failure must not stop the collection.
        void ensureSecretKey().catch((err) => logger.error({ code: (err as { code?: string }).code }, "The credential encryption key could not be created"));
      };
      const server = bindAddress ? app.listen(port, bindAddress, onListening) : app.listen(port, onListening);
      Object.assign(server, CONNECTIONS);
    })
    .catch((err) => {
      logger.fatal(
        { err },
        "Fatal error during server startup (migrations or seed failed)",
      );
      process.exit(1);
    });
}
