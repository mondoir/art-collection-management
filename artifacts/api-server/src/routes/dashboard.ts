import { active, due, latestValuations, valueOfNewest, currencyOfNewest, latestInspections, gradeOfNewest } from "../lib/effective-records";
import { today } from "../lib/calendar-date";
import { METRICS, overdueLoan } from "../lib/collection-metrics";
import { Router, type IRouter } from "express";
import { count, desc, isNull, sql } from "drizzle-orm";
import {
  db,
  artworksTable,
  locationsTable,
  movementsTable,
  entryExitsTable,
  conditionReportsTable,
  loansTable,
  auditLogsTable,
} from "@workspace/db";

const router: IRouter = Router();

router.get("/dashboard/summary", async (req, res, next) => {
  try {
    const canViewValuations = Boolean(
      req.operator?.permissions.canViewValuations,
    );
    const canViewAuditLogs = Boolean(
      req.operator?.permissions.canViewAuditLogs,
    );
    const aggregate = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`,
      );
      return Promise.all([
        tx
          .select({
            totalArtworks: sql<number>`count(*)::int`,
            accessionedCount: sql<number>`count(*) FILTER (WHERE ${METRICS.accessioned})::int`,
            onDisplayCount: sql<number>`count(*) FILTER (WHERE ${METRICS.on_display})::int`,
            inStorageCount: sql<number>`count(*) FILTER (WHERE ${METRICS.in_storage})::int`,
            onLoanInCount: sql<number>`count(*) FILTER (WHERE ${METRICS.loaned_in})::int`,
            onLoanOutCount: sql<number>`count(*) FILTER (WHERE ${METRICS.loaned_out})::int`,
            inConservationCount: sql<number>`count(*) FILTER (WHERE ${METRICS.conservation})::int`,
            publishedCount: sql<number>`count(*) FILTER (WHERE ${METRICS.published})::int`,
            unlocatedCount: sql<number>`count(*) FILTER (WHERE ${METRICS.unlocated})::int`,
            unverifiedCount: sql<number>`count(*) FILTER (WHERE ${METRICS.unverified})::int`,
            incompleteCount: sql<number>`count(*) FILTER (WHERE ${METRICS.incomplete})::int`,
          })
          .from(artworksTable)
          .where(active),
        canViewValuations
          ? tx
              .select({
                currency: currencyOfNewest.as("valuation_group"),
                total: sql<string>`COALESCE(SUM(${valueOfNewest}), 0)::text`,
                count: sql<number>`count(*) FILTER (WHERE ${valueOfNewest} IS NOT NULL)::int`,
              })
              .from(artworksTable)
              .leftJoin(latestValuations, sql`newest_value.artwork_id = "artworks".id`)
              .where(active)
              .groupBy(sql`1`)
          : Promise.resolve(
              [] as Array<{ currency: string; total: string; count: number }>,
            ),
        tx
          .select({ total: count() })
          .from(locationsTable)
          .where(isNull(locationsTable.deletedAt)),
        tx.select({ total: count() }).from(movementsTable),
        tx
          .select({
            entriesCount: sql<number>`count(*) FILTER (WHERE ${entryExitsTable.recordType} = 'entry')::int`,
            exitsCount: sql<number>`count(*) FILTER (WHERE ${entryExitsTable.recordType} = 'exit')::int`,
          })
          .from(entryExitsTable),
        tx
          .select({
            upcomingCount: sql<number>`count(*) FILTER (WHERE ${due})::int`,
          })
          .from(conditionReportsTable),
        tx
          .select({
            overdueLoansCount: sql<number>`count(*) FILTER (WHERE ${overdueLoan(today())})::int`,
            loansInCount: sql<number>`count(*) FILTER (WHERE ${loansTable.loanType} = 'loan_in' AND ${loansTable.status} IN ('active', 'overdue'))::int`,
            loansOutCount: sql<number>`count(*) FILTER (WHERE ${loansTable.loanType} = 'loan_out' AND ${loansTable.status} IN ('active', 'overdue'))::int`,
          })
          .from(loansTable),
        tx
          .select({ grade: gradeOfNewest.as("grade_group"), count: count() })
          .from(artworksTable)
          .leftJoin(latestInspections, sql`newest_grade.artwork_id = "artworks".id`)
          .where(active)
          .groupBy(sql`1`),
        tx
          .select({
            classification: artworksTable.classification,
            count: count(),
          })
          .from(artworksTable)
          .where(active)
          .groupBy(artworksTable.classification),
        canViewAuditLogs
          ? tx
              .select()
              .from(auditLogsTable)
              .orderBy(desc(auditLogsTable.createdAt))
              .limit(10)
          : Promise.resolve([]),
      ]);
    });
    const [
      [artAgg],
      valuationByCurrencyRows,
      [locAgg],
      [movAgg],
      [eeAgg],
      [condAgg],
      [loanAgg],
      conditionRows,
      classRows,
      recentAuditRows,
    ] = aggregate;
    const totalArtworks = Number(artAgg?.totalArtworks ?? 0);
    const accessionedCount = Number(artAgg?.accessionedCount ?? 0);
    const onDisplayCount = Number(artAgg?.onDisplayCount ?? 0);
    const inStorageCount = Number(artAgg?.inStorageCount ?? 0);
    const onLoanOutCount = Number(artAgg?.onLoanOutCount ?? 0);
    const inConservationCount = Number(artAgg?.inConservationCount ?? 0);
    const publishedCount = Number(artAgg?.publishedCount ?? 0);
    const verifiedCount = totalArtworks - Number(artAgg?.unverifiedCount ?? 0);
    const locatedCount = totalArtworks - Number(artAgg?.unlocatedCount ?? 0);
    const cataloguedCount = totalArtworks - Number(artAgg?.incompleteCount ?? 0);
    const valuationTotalsByCurrency = canViewValuations
      ? valuationByCurrencyRows
          .filter((r) => Number(r.count) > 0)
          .map((r) => ({
            currency: r.currency,
            total: String(r.total ?? "0"),
            count: Number(r.count ?? 0),
          }))
      : [];
    // MCM-072-11: Never emit a raw cross-currency aggregate when multiple currencies exist
    const totalValuationAed = !canViewValuations
      ? null
      : valuationTotalsByCurrency.length === 0
        ? "0"
        : valuationTotalsByCurrency.length === 1
          ? valuationTotalsByCurrency[0]!.total
          : null;

    const locationsTotal = Number(locAgg?.total ?? 0);
    const movementsTotal = Number(movAgg?.total ?? 0);
    const entriesCount = Number(eeAgg?.entriesCount ?? 0);
    const exitsCount = Number(eeAgg?.exitsCount ?? 0);
    const upcomingConditionChecksCount = Number(condAgg?.upcomingCount ?? 0);
    const onLoanInCount = Number(artAgg?.onLoanInCount ?? 0);
    const overdueLoansCount = Number(loanAgg?.overdueLoansCount ?? 0);
    const loansInCount = Number(loanAgg?.loansInCount ?? 0);
    const loansOutCount = Number(loanAgg?.loansOutCount ?? 0);

    const verifiedInventoryPct =
      totalArtworks > 0 ? Math.round((verifiedCount / totalArtworks) * 100) : 0;
    const locatedPct =
      totalArtworks > 0 ? Math.round((locatedCount / totalArtworks) * 100) : 0;
    const cataloguedPct =
      totalArtworks > 0
        ? Math.round((cataloguedCount / totalArtworks) * 100)
        : 0;

    // Honest Documentation Health indicators (F5: never claim "compliant" or hardcode healthy statuses)
    const missingLocationCount = Math.max(0, totalArtworks - locatedCount);
    const unverifiedCount = Math.max(0, totalArtworks - verifiedCount);
    const uncataloguedCount = Math.max(0, totalArtworks - cataloguedCount);

    const recordChecks = [
      {
        procedureNumber: 1,
        procedureName: "Location Assignment",
        showsProgress: true,
        completionPercent: locatedPct,
        status:
          totalArtworks > 0 && missingLocationCount === 0
            ? "healthy"
            : "attention",
        recordCount: locatedCount,
        notes:
          missingLocationCount === 0
            ? `${locatedCount} of ${totalArtworks} active objects assigned to ${locationsTotal} tracked locations (${movementsTotal} movement logs).`
            : `${missingLocationCount} active object(s) have no current location recorded.`,
      },
      {
        procedureNumber: 2,
        procedureName: "Core Catalogue Completeness",
        showsProgress: true,
        completionPercent: cataloguedPct,
        status:
          totalArtworks > 0 && cataloguedPct >= 80 ? "healthy" : "attention",
        recordCount: cataloguedCount,
        notes:
          uncataloguedCount === 0
            ? "Description, dimensions, and provenance populated across active records."
            : `${uncataloguedCount} active object(s) missing core catalogue fields (description, dimensions, or provenance).`,
      },
      {
        procedureNumber: 3,
        procedureName: "Inventory Verification",
        showsProgress: true,
        completionPercent: verifiedInventoryPct,
        status:
          totalArtworks > 0 && verifiedInventoryPct >= 90
            ? "healthy"
            : "attention",
        recordCount: verifiedCount,
        notes:
          unverifiedCount === 0
            ? `${verifiedCount} of ${totalArtworks} active objects marked verified.`
            : `${unverifiedCount} active object(s) have not yet been verified in an inventory check.`,
      },
      {
        procedureNumber: 4,
        procedureName: "Accession Register Coverage",
        showsProgress: false,
        completionPercent:
          totalArtworks > 0
            ? Math.round((accessionedCount / totalArtworks) * 100)
            : 0,
        status: accessionedCount > 0 ? "healthy" : "attention",
        recordCount: accessionedCount,
        notes: `${accessionedCount} object(s) recorded under permanent collection ownership.`,
      },
      {
        procedureNumber: 5,
        procedureName: "Loan Return Tracking",
        showsProgress: true,
        completionPercent:
          loansOutCount + loansInCount === 0
            ? 0
            : Math.max(
                0,
                Math.round(
                  ((loansOutCount + loansInCount - overdueLoansCount) /
                    (loansOutCount + loansInCount)) *
                    100,
                ),
              ),
        status:
          loansOutCount + loansInCount === 0
            ? "not_applicable"
            : overdueLoansCount === 0
              ? "healthy"
              : "attention",
        recordCount: loansOutCount + loansInCount,
        notes:
          loansOutCount + loansInCount === 0
            ? "No active loans recorded."
            : overdueLoansCount === 0
              ? `${loansOutCount} outgoing and ${loansInCount} incoming loan(s) within scheduled return dates.`
              : `${overdueLoansCount} loan(s) past scheduled return date require immediate follow-up.`,
      },
      {
        procedureNumber: 6,
        procedureName: "Entry & Exit Receipts",
        showsProgress: false,
        completionPercent:
          entriesCount + exitsCount > 0
            ? Math.min(
                100,
                Math.round(
                  ((entriesCount + exitsCount) / Math.max(1, totalArtworks)) *
                    100,
                ),
              )
            : 0,
        status: entriesCount + exitsCount > 0 ? "healthy" : "not_applicable",
        recordCount: entriesCount + exitsCount,
        notes:
          entriesCount + exitsCount === 0
            ? "No entry or exit receipts recorded yet."
            : `${entriesCount} object entry receipt(s) and ${exitsCount} object exit receipt(s) recorded.`,
      },
    ];

    res.json({
      totalArtworks,
      accessionedCount,
      onDisplayCount,
      inStorageCount,
      onLoanOutCount,
      onLoanInCount,
      inConservationCount,
      publishedCount,
      totalValuationAed,
      valuationTotalsByCurrency,
      overdueLoansCount,
      upcomingConditionChecksCount,
      conditionBreakdown: conditionRows.map((r) => ({
        grade: r.grade,
        count: Number(r.count),
      })),
      classificationBreakdown: classRows.map((r) => ({
        classification: r.classification,
        count: Number(r.count),
      })),
      recordChecks,
      recentActivity: recentAuditRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
