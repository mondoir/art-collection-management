import type { Filters, Lists } from "@/features/paging/pages";
import { ReportError, verifyReport } from "./verify";

export type Reports = Pick<
  Lists,
  "loans" | "audit-logs" | "valuations" | "condition-reports" | "entry-exits"
> & { register: Lists["artworks"] };
const root = `${import.meta.env.BASE_URL}api/reports/`;

const query = (filters: Filters) =>
  new URLSearchParams(
    Object.entries(filters)
      .filter(([, v]) => v !== undefined && v !== "" && v !== "all")
      .map(([k, v]) => [k, String(v)]),
  );
/** Every record of an official report, from one database snapshot. */
export async function readComplete<K extends keyof Reports>(
  name: K,
  filters: Filters,
  each: (record: Reports[K]) => void,
  signal: AbortSignal,
  begin?: (total: number) => void,
) {
  const response = await fetch(`${root}${name}/complete?${query(filters)}`, {
    credentials: "include",
    cache: "no-store",
    signal,
  });
  if (!response.ok || !response.body) throw new ReportError("unavailable");
  const { scope } = filters;
  try {
    return await verifyReport(
      response.body,
      { report: name, scope: scope === undefined ? undefined : String(scope) },
      (record) => each(record as unknown as Reports[K]),
      begin,
    );
  } catch (error) {
    // The connection broke before the last line.
    throw error instanceof ReportError || signal.aborted
      ? error
      : new ReportError("interrupted");
  }
}
const PREVIEWS = new Set<keyof Reports>(["register", "loans", "audit-logs"]);
/** How many records the report has, without reading them. */
export async function readTotal(
  name: keyof Reports,
  filters: Filters,
  signal: AbortSignal,
) {
  const params = query(filters);
  params.set("limit", "1");
  const path = PREVIEWS.has(name) ? `reports/${name}` : name;
  const response = await fetch(
    `${import.meta.env.BASE_URL}api/${path}?${params}`,
    { credentials: "include", cache: "no-store", signal },
  );
  const total = Number(response.headers.get("x-total-count") ?? NaN);
  if (!response.ok || !Number.isSafeInteger(total))
    throw new ReportError("unavailable");
  return total;
}
