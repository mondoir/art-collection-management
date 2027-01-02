import { loanSummaries, receiptReview } from "../receipt-review";
import type { Request } from "express";
import { and, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { z } from "@workspace/api-zod";
import {
  artworksTable,
  auditLogsTable,
  conditionReportsTable,
  entryExitsTable,
  loanObjectsTable,
  loansTable,
  movementsTable,
  valuationsTable,
} from "@workspace/db";
import { formatArtworkRow, locationNames } from "../artwork-row";
import {
  confidential,
  hiddenLoan,
  hiddenReceipt,
  reportAccess,
} from "../document-policy";
import { conditionColumns, inCare } from "../effective-records";
import { catalogueColumns, type Tx } from "../publication-policy";
import { InvalidFilter, type Ledger } from "./ledger";
import { today } from "../calendar-date";

const id = z.coerce.number().int().positive().max(2147483647);
const word = z.string().trim().max(200);
const day = z.iso.date();
/** "all" and an empty value are the interface's words for no filter. */
const choice = <T extends z.ZodType>(type: T) =>
  z.preprocess((v) => (v === "" || v === "all" ? undefined : v), type.optional());
/** A filter that cannot be honoured is refused, never dropped: dropping it would return a different register. */
function filters<T extends z.ZodRawShape>(req: Request, shape: T) {
  const parsed = z.object(shape).safeParse(req.query);
  if (!parsed.success)
    throw new InvalidFilter(
      `Invalid report filter: ${parsed.error.issues[0]?.path.join(".")}.`,
    );
  return parsed.data;
}
const priced = (req: Request) =>
  Boolean(req.operator?.permissions.canViewValuations);

type Work = { title: string; accessionNumber: string | null };
async function worksOf(tx: Tx, ids: (number | null)[]) {
  const wanted = [...new Set(ids.filter((v): v is number => v !== null))];
  if (!wanted.length) return new Map<number, Work>();
  const rows = await tx
    .select({
      id: artworksTable.id,
      title: artworksTable.title,
      accessionNumber: artworksTable.accessionNumber,
      objectNumber: artworksTable.objectNumber,
    })
    .from(artworksTable)
    .where(inArray(artworksTable.id, wanted));
  return new Map(
    rows.map((r) => [
      r.id,
      { title: r.title, accessionNumber: r.accessionNumber ?? r.objectNumber },
    ]),
  );
}
const describe = (work?: Work) => ({
  artworkTitle: work?.title ?? null,
  accessionNumber: work?.accessionNumber ?? null,
});
function matches(search: string | undefined, columns: AnyPgColumn[], work?: AnyPgColumn) {
  if (!search) return undefined;
  const term = `%${search}%`;
  return or(
    ...columns.map((column) => ilike(column, term)),
    work &&
      sql`EXISTS(SELECT FROM artworks a WHERE a.id=${work} AND (a.title ILIKE ${term} OR a.accession_number ILIKE ${term} OR a.object_number ILIKE ${term}))`,
  );
}

const REGISTERS = ["accession", "inventory", "all"] as const;
const registerFilters = {
  scope: z.enum(REGISTERS).default("inventory"),
  status: choice(word),
  locationId: choice(id),
};
type RegisterFilters = {
  scope: (typeof REGISTERS)[number];
  status?: string;
  locationId?: number;
};
/**
 * accession: the permanent accessioned collection.
 * inventory: objects in care, including approved disposals until handover.
 * all: every catalogue record that is not deleted.
 */
const registered = ({ scope, status, locationId }: RegisterFilters) =>
  and(
    isNull(artworksTable.deletedAt),
    scope === "accession"
      ? and(
          sql`${artworksTable.accessionNumber} IS NOT NULL`,
          eq(artworksTable.numberType, "accession"),
        )
      : scope === "inventory"
        ? inCare
        : undefined,
    status ? eq(artworksTable.status, status) : undefined,
    locationId ? eq(artworksTable.currentLocationId, locationId) : undefined,
  );

const register: Ledger = {
  table: artworksTable,
  newest: artworksTable.createdAt,
  where: (req) => registered(filters(req, registerFilters)),
  scope: (req) => filters(req, registerFilters).scope,
  // An inventory is checked room by room.
  group: (req) =>
    filters(req, registerFilters).scope === "inventory"
      ? sql`coalesce((SELECT name FROM locations WHERE locations.id=${artworksTable.currentLocationId}),'')`
      : undefined,
  async load(req, tx, ids) {
    const rows = await tx
      .select(catalogueColumns)
      .from(artworksTable)
      .where(inArray(artworksTable.id, ids));
    const names = await locationNames(
      rows.flatMap((r) => [r.normalLocationId, r.currentLocationId]),
      tx,
    );
    return rows.map((r) => formatArtworkRow(r, names, priced(req)));
  },
};

const loans: Ledger = {
  table: loansTable,
  newest: loansTable.createdAt,
  where: () => undefined,
  async load(req, tx, ids) {
    const rows = await tx
      .select()
      .from(loansTable)
      .where(inArray(loansTable.id, ids));
    const links = await tx
      .select({
        loanId: loanObjectsTable.loanId,
        artworkId: artworksTable.id,
        title: artworksTable.title,
        accessionNumber: sql<
          string | null
        >`coalesce(${artworksTable.accessionNumber},${artworksTable.objectNumber})`,
      })
      .from(loanObjectsTable)
      .innerJoin(artworksTable, eq(artworksTable.id, loanObjectsTable.artworkId))
      .where(inArray(loanObjectsTable.loanId, ids))
      .orderBy(loanObjectsTable.loanId, loanObjectsTable.artworkId);
    const primary = await worksOf(tx, rows.map((r) => r.artworkId));
    const members = new Map<number, typeof links>();
    for (const link of links) {
      const list = members.get(link.loanId);
      if (list) list.push(link);
      else members.set(link.loanId, [link]);
    }
    return rows.map((r) => {
      const work = primary.get(r.artworkId);
      const linkedObjects = [
        {
          artworkId: r.artworkId,
          accessionNumber: work?.accessionNumber ?? null,
          title: work?.title ?? `#${r.artworkId}`,
        },
        ...(members.get(r.id) ?? [])
          .filter((m) => m.artworkId !== r.artworkId)
          .map(({ loanId: _, ...member }) => member),
      ];
      return {
        ...r,
        ...(priced(req) ? {} : hiddenLoan),
        ...describe(work),
        objectCount: linkedObjects.length,
        linkedObjects,
        createdAt: r.createdAt.toISOString(),
      };
    });
  },
};

const auditLogs: Ledger = {
  table: auditLogsTable,
  newest: auditLogsTable.createdAt,
  permission: "canViewAuditLogs",
  where(req) {
    const f = filters(req, {
      procedure: choice(word),
      actorEmail: choice(word),
      search: choice(word),
      from: choice(day),
      to: choice(day),
    });
    const l = auditLogsTable;
    return and(
      // Whole days, in UTC, both ends included.
      f.from ? sql`${l.createdAt} >= ${f.from}::date::timestamp AT TIME ZONE 'UTC'` : undefined,
      f.to ? sql`${l.createdAt} < (${f.to}::date + 1)::timestamp AT TIME ZONE 'UTC'` : undefined,
      f.procedure ? eq(l.procedure, f.procedure) : undefined,
      f.actorEmail ? eq(l.actorEmail, f.actorEmail) : undefined,
      matches(f.search, [
        l.summary,
        l.actorName,
        l.actorEmail,
        l.action,
        l.procedure,
        l.detailsJson,
      ]),
    );
  },
  async load(_req, tx, ids) {
    const rows = await tx
      .select()
      .from(auditLogsTable)
      .where(inArray(auditLogsTable.id, ids));
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  },
};

const valuationFilters = {
  ...registerFilters,
  scope: choice(z.enum(REGISTERS)),
  artworkId: choice(id),
  valuationType: choice(word),
  search: choice(word),
  renewal: choice(z.enum(["overdue", "due_soon"])),
};
/** The latest appraisal of its kind for a work still in care, with a renewal date that has passed or is close. */
function renewalDue(renewal: "overdue" | "due_soon") {
  const now = today();
  const soon = new Date(Date.parse(now) + 90 * 86_400_000).toISOString().slice(0, 10);
  const v = valuationsTable;
  return and(
    renewal === "overdue" ? sql`${v.renewalDueDate} < ${now}` : sql`${v.renewalDueDate} >= ${now} AND ${v.renewalDueDate} <= ${soon}`,
    sql`NOT EXISTS (SELECT FROM valuations n WHERE n.artwork_id = valuations.artwork_id AND n.valuation_type IN (valuations.valuation_type, 'valuation_withdrawn') AND (n.valuation_date, n.id) > (valuations.valuation_date, valuations.id))`,
    sql`EXISTS (SELECT FROM artworks a WHERE a.id = valuations.artwork_id AND a.deleted_at IS NULL AND a.status <> 'deaccessioned')`,
  );
}
const valuations: Ledger = {
  table: valuationsTable,
  newest: valuationsTable.valuationDate,
  permission: "canViewValuations",
  scope: (req) => filters(req, valuationFilters).scope,
  // Filtered by renewal, the most urgent comes first.
  group: (req) => (filters(req, valuationFilters).renewal ? sql`${valuationsTable.renewalDueDate} ASC` : undefined),
  where(req) {
    const f = filters(req, valuationFilters);
    const v = valuationsTable;
    return and(
      f.artworkId ? eq(v.artworkId, f.artworkId) : undefined,
      f.valuationType ? eq(v.valuationType, f.valuationType) : undefined,
      f.scope || f.status || f.locationId
        ? sql`${v.artworkId} IN (SELECT ${artworksTable.id} FROM ${artworksTable} WHERE ${registered({ ...f, scope: f.scope ?? "all" })})`
        : undefined,
      f.renewal ? renewalDue(f.renewal) : undefined,
      matches(
        f.search,
        [v.valuerName, v.valuerOrganization, v.valuationType, v.currency, v.vatTreatment],
        v.artworkId,
      ),
    );
  },
  async load(_req, tx, ids) {
    const rows = await tx
      .select()
      .from(valuationsTable)
      .where(inArray(valuationsTable.id, ids));
    const works = await worksOf(tx, rows.map((r) => r.artworkId));
    return rows.map((r) => {
      const isWithdrawal = r.valuationType === "valuation_withdrawn";
      return {
        ...r,
        isWithdrawal,
        effectiveAmountAed: isWithdrawal ? null : r.amountAed,
        ...describe(works.get(r.artworkId)),
        createdAt: r.createdAt.toISOString(),
      };
    });
  },
};

const conditionViews = {
  treatment: sql`(${conditionReportsTable.treatmentRecommended} AND ${conditionReportsTable.treatmentStatus} <> 'completed')`,
  due: conditionColumns.isDue.sql as SQL,
};
const conditionReports: Ledger = {
  table: conditionReportsTable,
  newest: conditionReportsTable.inspectionDate,
  where(req) {
    const f = filters(req, {
      artworkId: choice(id),
      view: choice(z.enum(["treatment", "due"])),
      search: choice(word),
    });
    const c = conditionReportsTable;
    return and(
      f.artworkId ? eq(c.artworkId, f.artworkId) : undefined,
      f.view && conditionViews[f.view],
      matches(
        f.search,
        [c.inspectorName, c.summary, c.conditionGrade, c.priority],
        c.artworkId,
      ),
    );
  },
  async load(req, tx, ids) {
    const rows = await tx
      .select(conditionColumns)
      .from(conditionReportsTable)
      .where(inArray(conditionReportsTable.id, ids));
    const works = await worksOf(tx, rows.map((r) => r.artworkId));
    const documents = await reportAccess(req, rows);
    return rows.map((r) => ({
      ...r,
      ...documents(r),
      ...describe(works.get(r.artworkId)),
      createdAt: r.createdAt.toISOString(),
    }));
  },
};

const entryExits: Ledger = {
  table: entryExitsTable,
  newest: entryExitsTable.recordedDate,
  where(req) {
    const f = filters(req, { recordType: choice(word), search: choice(word) });
    const e = entryExitsTable;
    // A search must not reveal what the reply hides from this role.
    return and(
      f.recordType ? eq(e.recordType, f.recordType) : undefined,
      matches(
        f.search,
        [
          e.referenceNumber,
          e.objectSummary,
          e.reason,
          e.status,
          ...(confidential(req) ? [e.counterpartyName] : []),
        ],
        e.artworkId,
      ),
    );
  },
  async load(req, tx, ids) {
    const rows = await tx
      .select()
      .from(entryExitsTable)
      .where(inArray(entryExitsTable.id, ids));
    const works = await worksOf(tx, rows.map((r) => r.artworkId));
    const doubts = new Map((await receiptReview(tx, { receipts: ids })).map((row) => [row.receipt, row.doubt]));
    const loans = await loanSummaries(tx, confidential(req) ? rows.flatMap((r) => (r.sourceLoanId === null ? [] : [r.sourceLoanId])) : []);
    return rows.map((r) => ({
      ...r,
      discrepancy: doubts.get(r.id) ?? null,
      linkedLoan: loans.get(r.sourceLoanId!) ?? null,
      ...(confidential(req) ? {} : hiddenReceipt),
      ...describe(r.artworkId === null ? undefined : works.get(r.artworkId)),
      createdAt: r.createdAt.toISOString(),
    }));
  },
};

const movements: Ledger = {
  table: movementsTable,
  newest: movementsTable.movedAt,
  where(req) {
    const f = filters(req, { artworkId: choice(id), search: choice(word) });
    const m = movementsTable;
    const term = `%${f.search}%`;
    return and(
      f.artworkId ? eq(m.artworkId, f.artworkId) : undefined,
      f.search
        ? or(
            matches(f.search, [m.reason, m.authorizedBy], m.artworkId),
            sql`EXISTS(SELECT FROM locations l WHERE l.id IN (${m.fromLocationId},${m.toLocationId}) AND (l.code ILIKE ${term} OR l.name ILIKE ${term}))`,
          )
        : undefined,
    );
  },
  async load(_req, tx, ids) {
    const rows = await tx
      .select()
      .from(movementsTable)
      .where(inArray(movementsTable.id, ids));
    const works = await worksOf(tx, rows.map((r) => r.artworkId));
    const names = await locationNames(
      rows.flatMap((r) => [r.fromLocationId, r.toLocationId]),
      tx,
    );
    return rows.map((r) => ({
      ...r,
      ...describe(works.get(r.artworkId)),
      fromLocationName: r.fromLocationId
        ? (names.get(r.fromLocationId) ?? null)
        : null,
      toLocationName: names.get(r.toLocationId) ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  },
};

export const LEDGERS = {
  register,
  loans,
  "audit-logs": auditLogs,
  valuations,
  "condition-reports": conditionReports,
  "entry-exits": entryExits,
  movements,
} as const satisfies Record<string, Ledger>;
export type LedgerName = keyof typeof LEDGERS;
