import type { LucideIcon } from "lucide-react";
import type { Filters } from "@/features/paging/pages";
import type { Reports } from "./complete";

export interface ReportContext {
  filters: { status: string; locationId: string };
  currency: string;
  taxLabel: string;
  money: (
    amount: string | number,
    currency: string | null | undefined,
    amountOnly?: boolean,
  ) => string;
}
/** One ledger of a report, read a record at a time. */
export interface Source {
  ledger: keyof Reports;
  filters: Filters;
  /** Counts the record and returns its line, if it has one. */
  each: (
    record: Reports[keyof Reports],
    target: "csv" | "print",
  ) => unknown[] | void;
  /** Needed for the totals of a printed report and for nothing else. */
  totalsOnly: boolean;
}
export const source = <K extends keyof Reports>(
  ledger: K,
  filters: Filters,
  each: (record: Reports[K], target: "csv" | "print") => unknown[] | void,
  totalsOnly = false,
): Source => ({ ledger, filters, each: each as Source["each"], totalsOnly });

/** A report being produced. Nothing in it grows with the collection. */
export interface OpenReport {
  title: string;
  procedure: string;
  subtitle: string;
  columns: string[];
  amountColumn?: number;
  /** Printed columns, when the page is too narrow for all of them. */
  printColumns?: number;
  sources: Source[];
  /** Meaningful after every source has been read to its end. */
  summary: () => { label: string; value: string }[];
}
export interface Report {
  id: string;
  icon: LucideIcon;
  procedure: string;
  title: string;
  desc: (ctx: ReportContext) => string;
  confidential: boolean;
  file: string;
  /** The totals shown before anybody asks for the report itself. */
  counts: (
    ctx: ReportContext,
  ) => { label: string; ledger: keyof Reports; filters?: Filters }[];
  open: (ctx: ReportContext) => OpenReport;
}
