import { say } from "../../lib/i18n/phrase.ts";
import type {
  AcquisitionRecord,
  Artwork,
  AuditLogEntry,
  ConditionReport,
  DocumentationPlanRecord,
  EntryExitRecord,
  IncidentRecord,
  LoanRecord,
  LocationAuditRecord,
  MovementRecord,
  OrgUser,
  ValuationRecord,
} from "@workspace/api-client-react";
type Register = Record<string, unknown> & { id: number };
export type Lists = {
  artworks: Artwork;
  loans: LoanRecord;
  users: OrgUser;
  "audit-logs": AuditLogEntry;
  movements: MovementRecord;
  "entry-exits": EntryExitRecord;
  "condition-reports": ConditionReport;
  valuations: ValuationRecord;
  acquisitions: AcquisitionRecord;
  "location-audits": LocationAuditRecord;
  "documentation-plans": DocumentationPlanRecord;
  incidents: IncidentRecord;
  "checklists/progress": { id: number; stepKey: string };
  "collection-uses": Register;
  "collection-reviews": Register;
  "conservation-treatments": Register;
  "insurance-policies": Register;
  "emergency-plans": Register;
  reproductions: Register;
  shipments: Register;
  "insurance-claims": Register;
};
export type Filters = Record<string, string | number | undefined>;
const root = `${import.meta.env.BASE_URL}api/`;
const batchSize = 100;
export async function readPage<K extends keyof Lists>(
  resource: K,
  filters: Filters,
  offset: number,
  limit: number,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
  });
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== "") params.set(key, String(value));
  const res = await fetch(`${root}${resource}?${params}`, {
    credentials: "include",
    signal,
    cache: "no-store",
  });
  const total = res.headers.get("x-total-count");
  if (!res.ok || total === null || !/^\d+$/.test(total))
    throw Object.assign(new Error(say("Failed to load collection page.")), { status: res.status });
  const items = (await res.json()) as Lists[K][];
  if (!Array.isArray(items) || items.length > limit)
    throw new Error(say("Invalid collection response."));
  return {
    items,
    total: Number(total),
    published: Number(res.headers.get("x-published-count")),
  };
}
export async function readAll<T extends { id: number }>(
  load: (
    offset: number,
    limit: number,
  ) => Promise<{ items: T[]; total: number }>,
) {
  const all: T[] = [];
  const ids = new Set<number>();
  let expected: number | undefined;
  do {
    const page = await load(all.length, batchSize);
    expected ??= page.total;
    for (const row of page.items) {
      ids.add(row.id);
      all.push(row);
    }
    if (
      page.total !== expected ||
      all.length > expected ||
      all.length !== ids.size ||
      (!page.items.length && all.length < expected)
    )
      throw new Error(say("Collection changed during export. Retry."));
  } while (all.length < expected);
  return all;
}
