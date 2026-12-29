import {checkReceipts} from "./receipt-archive";
import {unreadable,type PolicyRecord} from "./policy-invariant";
import {checkRights} from "./portable-history";
import {checkRegister} from "./register-archive";
import {validateRecovery} from "./recovery-policy";
import { COMPLETE_FORMAT, type ArchiveContents } from "./archive-container";
import type { BackupArchivePayload } from "./backup-codec";
import { ARCHIVE_DATASET_MANIFEST, MANIFEST_VERSION } from "./backup-manifest";
import { normalizeRows, checkReferences, validateHeader } from "./backup-rows";
import { checkBundle } from "./backup-bundle";

export function validateArchiveIntegrity(
  archive: BackupArchivePayload,
  contents?: ArchiveContents,
) {
  if ((archive.format === COMPLETE_FORMAT) !== !!contents)
    throw new Error("Invalid archive header.");
  const d = archive.data as unknown as Record<string, unknown>;
  if (!d || typeof d !== "object") {
    throw new Error(
      "Restore aborted: archive payload is missing its dataset object.",
    );
  }

  if (
    !archive.counts ||
    typeof archive.counts !== "object" ||
    Object.keys(archive.counts).length === 0
  ) {
    throw new Error(
      "Restore aborted: archive is missing its dataset counts manifest.",
    );
  }

  const manifestVer =
    archive.manifestVersion === undefined ? 1 : archive.manifestVersion;
  if (!Number.isInteger(manifestVer) || manifestVer < 1 || manifestVer > MANIFEST_VERSION) {
    throw new Error(
      `Restore aborted: unsupported manifestVersion "${String(archive.manifestVersion)}". Supported versions are 1 to ${MANIFEST_VERSION}.`,
    );
  }
  // R8-03: Require EVERY table in the canonical manifest to exist in BOTH archive.data AND archive.counts with exact length parity
  const countToDataKey: Record<string, string> = Object.create(null);
  for (const dataset of ARCHIVE_DATASET_MANIFEST) {
    const { dataKey, countKey } = dataset;
    countToDataKey[countKey] = dataKey;
    // From before the dataset existed: a record that names one of its rows is
    // still refused with the other references.
    if ("since" in dataset && manifestVer < dataset.since && d[dataKey] === undefined && !Object.hasOwn(archive.counts, countKey)) continue;
    const arr = d[dataKey];
    if (!Array.isArray(arr)) {
      throw new Error(
        `Restore aborted: archive is incomplete (missing required dataset array '${dataKey}').`,
      );
    }
    if (!Object.prototype.hasOwnProperty.call(archive.counts, countKey)) {
      throw new Error(
        `Restore aborted: archive counts manifest is incomplete (missing required count '${countKey}'). Pre-launch archives created before manifestVersion 2 are rejected rather than silently emptying tables; create a fresh backup on the current build or recover with the matching legacy build.`,
      );
    }
    const declared = archive.counts[countKey];
    if (
      typeof declared !== "number" ||
      !Number.isInteger(declared) ||
      declared < 0
    ) {
      throw new Error(
        `Restore aborted: invalid declared count for '${countKey}'.`,
      );
    }
    if (arr.length !== declared) {
      throw new Error(
        `Restore aborted: archive count mismatch for '${countKey}' (declared ${declared}, found ${arr.length}).`,
      );
    }
  }

  // Old writers included empty tables which are no longer part of recovery.
  const retired = new Set(["licenses", "apiKeys"]);
  const datasets = new Set<string>(Object.values(countToDataKey));
  for (const [key, rows] of Object.entries(d)) {
    if (
      !datasets.has(key) &&
      !(retired.has(key) && Array.isArray(rows) && !rows.length)
    )
      throw new Error("Archive contains an unsupported dataset.");
  }
  for (const [key, count] of Object.entries(archive.counts)) {
    if (
      !Object.hasOwn(countToDataKey, key) &&
      !(retired.has(key) && count === 0)
    )
      throw new Error("Archive contains an unsupported count.");
  }

  const legacyCurrency = validateHeader(archive, manifestVer);
  const dataTyped = Object.fromEntries(
    ARCHIVE_DATASET_MANIFEST.map(({ table, dataKey }) => [
      dataKey,
      normalizeRows(
        table,
        dataKey,
        archive.data[dataKey] ?? [],
        legacyCurrency,
        manifestVer,
      ),
    ]),
  ) as unknown as BackupArchivePayload["data"];
  checkRegister(archive,dataTyped.artworks);
  checkReceipts(archive,dataTyped);
  // Before anything is replaced. Exceptions that the application can show and
  // correct are restored as they were.
  const damaged = (dataTyped.insurancePolicies as unknown as PolicyRecord[]).findIndex(unreadable);
  if (damaged >= 0) throw new Error(`Invalid insurance period history at insurancePolicies[${damaged}].`);
  checkRights(archive);
  validateRecovery(archive);
  checkReferences(dataTyped, !!archive.recovery);
  return { data: dataTyped, ...checkBundle(archive.files, dataTyped, contents) };
}
