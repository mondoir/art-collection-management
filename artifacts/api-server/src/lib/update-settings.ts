import { ne } from "drizzle-orm";
import { backupSettingsTable, type db } from "@workspace/db";
import { latestReleaseUrl } from "../../../../lib/release-identity.mjs";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// A restored host copy can contain settings older than its migration ledger.
// The conditional write also protects a concurrent, already repaired row.
export async function normalizeUpdateSettings(tx: Transaction) {
  await tx
    .update(backupSettingsTable)
    .set({
      updateManifestUrl: latestReleaseUrl,
      lastUpdateCheckAt: null,
      lastKnownVersion: null,
      lastKnownReleaseDate: null,
      lastKnownReleaseNotes: null,
      lastVerifiedCheckAt: null,
      lastCheckFailure: null,
      lastKnownSecurity: false,
      updatedAt: new Date(),
    })
    .where(ne(backupSettingsTable.updateManifestUrl, latestReleaseUrl));
}
