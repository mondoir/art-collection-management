import {STORED_PASSWORD as PASSWORD} from "./credential-format";
import { getTableColumns } from "drizzle-orm";
import {
  getTableConfig,
  type PgTable,
  type PgColumn,
} from "drizzle-orm/pg-core";

import type { RoleName } from "./auth";
import type { BackupArchivePayload } from "./backup-codec";
import { ARCHIVE_DATASET_MANIFEST } from "./backup-manifest";
import { storedCurrency } from "../../../../lib/currency-catalogue.mjs";
import { normalizeDecimalMoney } from "./money";
import { APP_VERSION } from "./version";

type Row = Record<string, unknown>;
type Dataset = (typeof ARCHIVE_DATASET_MANIFEST)[number]["dataKey"];
const ROLES: Record<RoleName, true> = {
  super_admin: true,
  registrar: true,
  curator: true,
  conservator: true,
  viewer: true,
};
const STATUSES = new Set(["active", "suspended"]);
const MAX_INT = 2147483647;
const CURRENCY_FIELDS = new Set([
  "currencyCode",
  "valuationCurrency",
  "currency",
]);
const HISTORIC_CURRENCY = new Set(["artworks", "loans", "valuations"]);
const LEGACY_CUTOFF = [1, 0, 72] as const;
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const timestamp =
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/;

function dateValid(value: unknown, requireTime = false): value is string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}/.test(value) ||
    value.startsWith("0000")
  )
    return false;
  const day = value.slice(0, 10);
  const date = new Date(day);
  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().startsWith(day) &&
    ((!requireTime && value === day) ||
      (timestamp.test(value) && Number.isFinite(Date.parse(value))))
  );
}

function version(value: unknown) {
  const match =
    typeof value === "string" &&
    /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
  if (
    !match ||
    !match.slice(1).every((part) => Number.isSafeInteger(Number(part)))
  )
    throw new Error("Restore aborted: malformed or missing appVersion.");
  return [Number(match[1]), Number(match[2]), Number(match[3])] as const;
}
function compare(
  left: ReturnType<typeof version>,
  right: ReturnType<typeof version>,
) {
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

export function validateHeader(
  archive: BackupArchivePayload,
  manifest: number,
) {
  if (
    !["athar-backup-v1", "athar-backup-v2"].includes(archive.format) ||
    (archive.format === "athar-backup-v2" && manifest < 3) ||
    !dateValid(archive.createdAt, true) ||
    typeof archive.installationId !== "string" ||
    !archive.installationId.trim()
  )
    throw new Error("Invalid archive header.");
  const release = version(archive.appVersion);
  const running = version(APP_VERSION);
  if (release[0] !== running[0])
    throw new Error("Incompatible application release line.");
  if (compare(release, running) > 0)
    throw new Error("Unsupported future appVersion.");
  if (manifest < 3 && compare(release, LEGACY_CUTOFF) < 0) {
    const currency = storedCurrency(
      archive.data.orgSettings?.[0]?.currencyCode,
    );
    if (!currency)
      throw new Error("Legacy orgSettings.currencyCode is missing or invalid.");
    return currency;
  }
  return null;
}

function validValue(column: PgColumn, key: string, value: unknown): boolean {
  if (column.dataType === "date") return dateValid(value, true);
  if (column.dataType === "boolean") return typeof value === "boolean";
  if (column.dataType === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return false;
    if (column.columnType === "PgReal")
      return (
        Number.isFinite(Math.fround(value)) &&
        (!value || Math.fround(value) !== 0)
      );
    return (
      Number.isInteger(value) &&
      value <= MAX_INT &&
      value >= -MAX_INT - 1 &&
      (!column.primary || value > 0)
    );
  }
  // A list of names.
  if (column.dataType === "array")
    return Array.isArray(value) && value.every((item) => typeof item === "string" && !item.includes("\0"));
  if (column.dataType === "json")
    return (
      !!value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.values(value).every(
        (v) =>
          v &&
          typeof v === "object" &&
          !Array.isArray(v) &&
          Object.values(v).every((t) => typeof t === "string"),
      ) &&
      !JSON.stringify(value).includes("\\u0000")
    );
  if (
    column.dataType !== "string" ||
    typeof value !== "string" ||
    value.includes("\0")
  )
    return false;
  // creationDate holds free-form catalogue descriptions such as 'circa 1900'.
  if (key !== "creationDate" && /(?:Date|At)$/.test(key))
    return dateValid(value);
  return !(column.notNull && !column.hasDefault && !value.trim());
}

function validateUser(row: Row) {
  const addr = row.email;
  if (
    typeof addr !== "string" ||
    !email.test(addr) ||
    addr !== addr.toLowerCase() ||
    typeof row.role !== "string" ||
    !Object.hasOwn(ROLES, row.role) ||
    typeof row.status !== "string" ||
    !STATUSES.has(row.status) ||
    (row.passwordHash != null &&
      (typeof row.passwordHash !== "string" ||
        !PASSWORD.test(row.passwordHash)))
  ) {
    throw new Error(
      "Invalid user identity, role, status or password encoding.",
    );
  }
}

export function normalizeRows(
  table: PgTable,
  dataset: Dataset,
  rows: Row[],
  legacyCurrency: string | null,
  manifest: number,
) {
  return rows.map(rowReader(table, dataset, legacyCurrency, manifest, true));
}
/** The rules for one row. Unique values need memory for every row read. */
export function rowReader(
  table: PgTable,
  dataset: Dataset,
  legacyCurrency: string | null,
  manifest: number,
  identities: boolean,
) {
  const columns = getTableColumns(table);
  const entries = Object.entries(columns);
  const names = new Map(entries.map(([key, c]) => [c.name, key]));
  const unique = entries
    .filter(([, c]) => c.primary || c.isUnique)
    .map(([key]) => [key]);
  for (const constraint of getTableConfig(table).primaryKeys)
    unique.push(constraint.columns.map((c) => names.get(c.name)!));
  // SQL migration 0004 adds a functional index beyond the Drizzle declaration.
  if (dataset === "checklistProgress")
    unique.push(["workflowKey", "artworkId", "stepKey"]);
  const indexes = identities
    ? unique.map((keys) => ({ keys, seen: new Set<string>() }))
    : [];
  return (input: Row, i: number): Row => {
    const location = `${dataset}[${i}]`;
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new Error(`Invalid row at ${location}.`);
    // An ordinary object: V8 keeps one with no prototype as a dictionary, several times larger.
    // Only declared column names are ever assigned below.
    const row: Row = {};
    for (const [raw, value] of Object.entries(input)) {
      const key = names.get(raw) ?? raw;
      if (!Object.hasOwn(columns, key) || Object.hasOwn(row, key))
        throw new Error(`Unknown or ambiguous column in ${location}.`);
      row[key] = value;
    }
    for (const [key, column] of entries) {
      const value = row[key];
      // An organisation which never finished setup has chosen no currency yet.
      // A new server is in that state when a backup is restored onto it.
      if (CURRENCY_FIELDS.has(key) && dataset === "orgSettings" && value === "" && row["onboardingCompleted"] !== true) {
        row[key] = "";
      } else if (CURRENCY_FIELDS.has(key)) {
        const inherited =
          value == null && HISTORIC_CURRENCY.has(dataset)
            ? legacyCurrency
            : null;
        const code = inherited ?? storedCurrency(value);
        if (!code)
          throw new Error(
            `manifestVersion ${manifest} requires explicit ${key} on ${location} with valid ISO 4217 currency.`,
          );
        row[key] = code;
      } else if (value == null) {
        if (
          column.primary ||
          (column.notNull && (value === null || !column.hasDefault))
        )
          throw new Error(`Missing required ${location}.${key}.`);
      } else if (column.columnType === "PgNumeric") {
        if (typeof value !== "string" || !/^\d+(?:\.\d{1,4})?$/.test(value))
          throw new Error(`Invalid exact decimal at ${location}.${key}.`);
        row[key] = normalizeDecimalMoney(value, { fixedScale: 4 });
      } else if (!validValue(column, key, value))
        throw new Error(`Invalid ${location}.${key}.`);
    }
    if (dataset === "orgUsers") validateUser(row);
    for (const { keys, seen } of indexes) {
      const values = keys.map((key) => row[key]);
      if (keys.length === 1 && values[0] == null) continue;
      const identity = JSON.stringify(values);
      if (seen.has(identity))
        throw new Error(`Duplicate ${dataset} identity (${keys.join(", ")}).`);
      seen.add(identity);
    }
    return row;
  };
}

/** Works named by a record of an earlier release, beside any join rows. */
export function linkedArtworks(parent: Row): number[] {
  if (parent.artworkIdsJson == null) return [];
  let extra: unknown;
  try {
    extra = JSON.parse(String(parent.artworkIdsJson));
  } catch {
    throw new Error("Malformed artwork references.");
  }
  if (!Array.isArray(extra)) throw new Error("Invalid artwork reference list.");
  if (extra.some((id) => typeof id !== "number"))
    throw new Error("Invalid linked artwork.");
  return extra as number[];
}

// Earlier releases stored artwork memberships as JSON instead of join rows.
// Check these references even when a modern join table is present.
function normalizeLinks(
  parents: Row[],
  links: Row[],
  parentKey: string,
  artworkIds: Set<unknown>,
) {
  const backfill = links.length === 0;
  for (const parent of parents) {
    const ids = new Set<number>();
    if (typeof parent.artworkId === "number") ids.add(parent.artworkId);
    for (const id of linkedArtworks(parent)) {
      if (!artworkIds.has(id)) throw new Error("Invalid linked artwork.");
      ids.add(id);
    }
    if (backfill)
      for (const artworkId of ids)
        links.push({ [parentKey]: parent.id, artworkId });
  }
}

/** A collection without an administrator or a currency cannot be recovered. */
export function checkAccounts(users: Row[], settings: number, destinationAccounts: boolean) {
  if (
    !users.some(
      (u) =>
        u.role === "super_admin" &&
        u.status === "active" &&
        (destinationAccounts || u.passwordHash) &&
        (!u.lockedUntil || Date.parse(String(u.lockedUntil)) <= Date.now()),
    )
  )
    throw new Error(
      destinationAccounts ? "Archive needs an active Super Admin identity." : "Archive needs an active unlocked password-enabled Super Admin.",
    );
  if (!settings) throw Error("Missing organisation currency settings. Review the source before recovery.");
  if (settings > 1)
    throw new Error("Ambiguous organization settings.");
}
/** Arrival evidence must name an entry receipt that lists the same object. */
function checkReceiptEvidence(data: BackupArchivePayload["data"]) {
  const entries = new Set(data.entryExits.filter((r) => r.recordType === "entry").map((r) => r.id));
  const members = new Set(data.entryExitObjects!.map((r) => `${r.entryExitId}:${r.artworkId}`));
  for (const dataset of ["movements", "conditionReports"] as const)
    for (const row of data[dataset])
      if (row.receiptId != null && (!entries.has(row.receiptId) || !members.has(`${row.receiptId}:${row.artworkId}`)))
        throw new Error(`Invalid receipt evidence in ${dataset}: record ${String(row.id)} names no entry receipt that lists its object.`);
}
export function checkReferences(data: BackupArchivePayload["data"], destinationAccounts = false) {
  if (destinationAccounts && data.orgUsers.some(u=>Object.hasOwn(u,"passwordHash") || Object.hasOwn(u,"lockedUntil") || Object.hasOwn(u,"mustChangePassword") || Object.hasOwn(u,"failedLoginAttempts"))) throw Error("Portable archives cannot contain credentials or sign-in state.");
  checkAccounts(data.orgUsers, data.orgSettings.length, destinationAccounts);
  const artIds = new Set(data.artworks.map((row) => row.id));
  normalizeLinks(data.loans, data.loanObjects!, "loanId", artIds);
  normalizeLinks(
    data.entryExits,
    data.entryExitObjects!,
    "entryExitId",
    artIds,
  );
  checkReceiptEvidence(data);
  // As the database holds it: how a party was assigned means nothing without one.
  if (data.entryExits.some((r) => r.counterpartyBasis != null && (r.counterpartyId == null || !["recorded", "confirmed"].includes(String(r.counterpartyBasis)))))
    throw new Error("Restore aborted: a receipt records how its party was assigned but not which party.");
  const ids = new Map<PgTable, Set<unknown>>();
  for (const { table, dataKey } of ARCHIVE_DATASET_MANIFEST)
    ids.set(table, new Set(data[dataKey]!.map((row) => row.id)));
  for (const { table, dataKey } of ARCHIVE_DATASET_MANIFEST) {
    const columns = Object.entries(getTableColumns(table));
    for (const fk of getTableConfig(table).foreignKeys) {
      const ref = fk.reference();
      const key = columns.find(([, c]) => c.name === ref.columns[0]?.name)?.[0];
      const target = ids.get(ref.foreignTable);
      if (
        !key ||
        !target ||
        ref.columns.length !== 1 ||
        ref.foreignColumns[0]?.name !== "id"
      )
        throw new Error(`Unsupported reference in ${dataKey}.`);
      for (const row of data[dataKey]!)
        if (row[key] != null && !target.has(row[key]))
          throw new Error(`Missing reference for ${dataKey}.${key}.`);
    }
  }
}
