import type { DemoStore } from "./demo-data";
import { sumDecimalMoney } from "./format";

type Row = Record<string, unknown>;
const blank = (value: unknown) => String(value ?? "").trim() === "";
const withStatus = (status: string) => (row: Row) => row.status === status;
/** The overview opens the catalogue with `show`, so each figure needs the same rule here. */
export const SHOWS: Record<string, (row: Row) => boolean> = {
  all: () => true,
  accessioned: () => true,
  on_display: withStatus("on_display"),
  in_storage: withStatus("in_storage"),
  loaned_out: withStatus("on_loan_out"),
  loaned_in: withStatus("on_loan_in"),
  conservation: withStatus("in_conservation"),
  published: (row) => Boolean(row.publishedPublic),
  unlocated: (row) => row.currentLocationId == null,
  unverified: (row) => row.inventoryVerified !== true,
  incomplete: (row) => blank(row.provenance) || blank(row.dimensions) || blank(row.briefDescription),
};

export function computeDashboard(store: DemoStore) {
  const artworks = store.artworks;
  const defaultCurrency = String((store.settings as Record<string, unknown>)["currencyCode"] ?? "").toUpperCase();
  const byCurr = new Map<string, string[]>();
  for (const a of artworks) {
    if (a.valuationAed == null || String(a.valuationAed).trim() === "") continue;
    const code = String(a.valuationCurrency ?? "").toUpperCase();
    const list = byCurr.get(code) ?? [];
    list.push(String(a.valuationAed));
    byCurr.set(code, list);
  }
  const valuationTotalsByCurrency = Array.from(byCurr.entries()).map(([currency, vals]) => ({
    currency,
    total: sumDecimalMoney(vals),
  }));
  const totalValuationAed = sumDecimalMoney(byCurr.get(defaultCurrency) ?? []);
  const countBy = (key: string, val: string) => artworks.filter((a) => a[key] === val).length;

  const conditionMap = new Map<string, number>();
  const classMap = new Map<string, number>();
  for (const a of artworks) {
    const g = String(a.conditionGrade || "unassessed");
    const c = String(a.classification || "other");
    conditionMap.set(g, (conditionMap.get(g) ?? 0) + 1);
    classMap.set(c, (classMap.get(c) ?? 0) + 1);
  }

  return {
    totalArtworks: artworks.length,
    totalValuationAed,
    valuationTotalsByCurrency,
    accessionedCount: artworks.length,
    onDisplayCount: countBy("status", "on_display"),
    inStorageCount: countBy("status", "in_storage"),
    onLoanOutCount: countBy("status", "on_loan_out"),
    onLoanInCount: countBy("status", "on_loan_in"),
    inConservationCount: countBy("status", "in_conservation"),
    publishedCount: artworks.filter((a) => Boolean(a.publishedPublic)).length,
    overdueLoansCount: 0,
    upcomingConditionChecksCount: 1,
    conditionBreakdown: Array.from(conditionMap.entries()).map(([grade, count]) => ({ grade, count })),
    classificationBreakdown: Array.from(classMap.entries()).map(([classification, count]) => ({ classification, count })),
    recentActivity: store.auditLogs.slice(0, 8),
    recordChecks: [
      { procedureNumber: 1, procedureName: "Object Entry", showsProgress: true, completionPercent: 85, status: "in_progress", recordCount: store.entryExits.length, notes: "Sample demo data: incoming delivery receipts logged." },
      { procedureNumber: 2, procedureName: "Acquisition & Accessioning", showsProgress: true, completionPercent: 90, status: "in_progress", recordCount: artworks.length, notes: "Sample demo data: accession numbers assigned to holdings." },
      { procedureNumber: 3, procedureName: "Location & Movement Control", showsProgress: true, completionPercent: 88, status: "in_progress", recordCount: store.movements.length, notes: "Sample demo data: vault and gallery locations tracked." },
      { procedureNumber: 4, procedureName: "Inventory", showsProgress: true, completionPercent: 92, status: "in_progress", recordCount: artworks.length, notes: "Sample demo data: core accountability fields populated." },
      { procedureNumber: 5, procedureName: "Cataloguing", showsProgress: true, completionPercent: 84, status: "in_progress", recordCount: artworks.length, notes: "Sample demo data: provenance, dimensions, and medium recorded." },
      { procedureNumber: 6, procedureName: "Object Exit", showsProgress: true, completionPercent: 80, status: "in_progress", recordCount: store.entryExits.length, notes: "Sample demo data: outgoing dispatch authorizations tracked." },
      { procedureNumber: 7, procedureName: "Loans In", showsProgress: true, completionPercent: 75, status: "in_progress", recordCount: countBy("status", "on_loan_in"), notes: "Sample demo data: incoming loan agreements and terms recorded." },
      { procedureNumber: 8, procedureName: "Loans Out", showsProgress: true, completionPercent: 85, status: "in_progress", recordCount: store.loans.length, notes: "Sample demo data: outgoing institutional loan records active." },
      { procedureNumber: 9, procedureName: "Documentation Planning", showsProgress: true, completionPercent: 70, status: "in_progress", recordCount: store.auditLogs.length, notes: "Sample demo data: illustrative backlog and documentation plan." },
    ],
  };
}
