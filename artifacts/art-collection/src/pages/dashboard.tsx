import { Link } from "wouter";
import { motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { useGetDashboardSummary } from "@workspace/api-client-react";
import { Page, PageHeader, Panel, Pill, SkeletonRows, ErrorState } from "@/components/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtDate, human } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { canOpen } from "@/lib/access";

/** Where to see the records behind each measure. */
const PROCEDURE_GAPS: Record<number, string> = {
  1: "/catalogue?show=unlocated",
  2: "/catalogue?show=incomplete",
  3: "/catalogue?show=unverified",
  4: "/catalogue?show=accessioned",
  5: "/loans",
  6: "/entry-exit",
};

const GRADE_COLOR: Record<string, string> = {
  excellent: "hsl(168 32% 34%)",
  good: "hsl(168 26% 50%)",
  fair: "hsl(32 68% 48%)",
  poor: "hsl(14 60% 46%)",
  critical: "hsl(355 58% 36%)",
};

export default function Dashboard() {
  const { data: d, isLoading, isError, refetch } = useGetDashboardSummary();
  const { settings, operator, formatMoney, t, tEnum } = useAppRuntime();
  const seesValues = Boolean(operator?.permissions.canViewValuations);
  const seesAudit = canOpen("/audit", operator);
  if (isError) return <Page><ErrorState onRetry={() => refetch()} /></Page>;

  const regionCountry = settings?.regionCountry ?? "";

  const totalGrades = d?.conditionBreakdown.reduce((s, g) => s + g.count, 0) || 1;
  const maxClass = Math.max(1, ...(d?.classificationBreakdown.map((c) => c.count) ?? [1]));
  // A procedure with nothing to measure is not a zero.
  const primary = d?.recordChecks.filter((p) => p.showsProgress && p.status !== "not_applicable") ?? [];
  const readiness = primary.length ? primary.reduce((s, p) => s + p.completionPercent, 0) / primary.length : 0;

  const kpis = d
    ? ([
        [t("dashAccessioned"), d.accessionedCount, "/catalogue?show=accessioned"],
        [t("dashOnDisplay"), d.onDisplayCount, "/catalogue?show=on_display"],
        [t("dashPublishedWeb"), d.publishedCount, "/catalogue?show=published"],
        [t("dashLoanedOut"), d.onLoanOutCount, "/catalogue?show=loaned_out"],
        [t("dashLoanedIn"), d.onLoanInCount, "/catalogue?show=loaned_in"],
        [t("dashInConservation"), d.inConservationCount, "/catalogue?show=conservation"],
      ] as const)
    : [];

  return (
    <Page>
      <PageHeader
        eyebrow={[t("dashEyebrow"), regionCountry].filter(Boolean).join(" : ")}
        title={t("dashTitle")}
        desc={t("dashDesc")}
      />
      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <Panel className="relative overflow-hidden p-7">
          <div className="eyebrow">{t("dashTotalVal")}</div>
          {isLoading ? (
            <Skeleton className="mt-3 h-14 w-80 bg-muted" />
          ) : !seesValues || !d?.valuationTotalsByCurrency?.length ? (
            <p className="mt-2 font-display text-2xl text-muted-foreground" data-testid="text-total-valuation">{t(seesValues ? "dashNoValuations" : "inRestricted")}</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2" data-testid="text-total-valuation" dir="ltr">
              {d.valuationTotalsByCurrency.map((row) => (
                <span key={row.currency} className="min-w-0 break-words font-display text-3xl font-light tracking-tight md:text-4xl only:md:text-5xl">
                  {formatMoney(row.total, row.currency)}
                </span>
              ))}
            </div>
          )}
          <div className="mt-6 grid grid-cols-3 gap-4 border-t border-border pt-5">
            <Stat href="/catalogue?show=all" label={t("dashObjects")} v={d?.totalArtworks} loading={isLoading} testid="text-total-artworks" />
            <Stat href="/loans?view=overdue" label={t("dashOverdueLoans")} v={d?.overdueLoansCount} loading={isLoading} alert={!!d?.overdueLoansCount} testid="text-overdue-loans" />
            <Stat href="/condition?view=due" label={t("dashChecksDue")} v={d?.upcomingConditionChecksCount} loading={isLoading} alert={!!d?.upcomingConditionChecksCount} testid="text-checks-due" />
          </div>
        </Panel>
        <Panel className="p-7">
          <div className="eyebrow">{t("dashReadiness")}</div>
          <div className="mt-3 flex items-center gap-6">
            <Ring pct={readiness} />
            <div className="text-sm text-muted-foreground">
              <p>
                <span className="font-display text-2xl text-foreground">
                  {primary.filter((p) => p.completionPercent >= 100).length}
                </span>{" "}
                {t("dashFullyRecorded", { total: primary.length })}
              </p>
              <p className="mt-2">{t("dashReadinessNote")}</p>
            </div>
          </div>
        </Panel>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-card-border bg-card-border sm:grid-cols-3 xl:grid-cols-6">
        {isLoading
          ? Array.from({ length: 6 }, (_, i) => <div key={i} className="bg-card px-5 py-4"><Skeleton className="h-12 w-20 bg-muted" /></div>)
          : kpis.map(([l, v, h], i) => (
              <Link key={h} href={h} className="group bg-card px-5 py-4 transition-colors hover:bg-accent/5" data-testid={`card-kpi-${i}`}>
                <div className="eyebrow flex justify-between">
                  {l}
                  <ArrowUpRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" />
                </div>
                <div className="mt-1 font-display text-3xl font-light">{v}</div>
              </Link>
            ))}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Panel title={t("dashConditionCensus")} eyebrow={t("catColCondition")} className="p-0">
          <div className="p-5">
            <div className="flex h-3 overflow-hidden rounded-sm">
              {d?.conditionBreakdown.map((g) => (
                <motion.div
                  key={g.grade}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  style={{
                    width: `${(g.count / totalGrades) * 100}%`,
                    background: GRADE_COLOR[g.grade] ?? "hsl(var(--muted-foreground))",
                    originX: 0,
                  }}
                />
              ))}
            </div>
            <ul className="mt-4 space-y-2">
              {isLoading ? (
                <SkeletonRows rows={4} />
              ) : (
                d?.conditionBreakdown.map((g) => (
                  <li key={g.grade} className="flex items-center gap-2 text-sm">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: GRADE_COLOR[g.grade] ?? "gray" }} />
                    <span className="flex-1">{tEnum(g.grade)}</span>
                    <span className="font-mono text-xs text-muted-foreground" dir="ltr">
                      {((g.count / totalGrades) * 100).toFixed(1)}%
                    </span>
                    <span className="w-8 text-end font-mono" dir="ltr">{g.count}</span>
                  </li>
                ))
              )}
            </ul>
          </div>
        </Panel>
        <Panel title={t("dashClassification")} eyebrow={t("catColClassification")} className="lg:col-span-2">
          <div className="space-y-2.5 p-5">
            {isLoading ? (
              <SkeletonRows rows={5} />
            ) : (
              d?.classificationBreakdown.map((c, i) => (
                <div key={c.classification} className="grid grid-cols-[140px_1fr_36px] items-center gap-3 text-sm">
                  <span className="truncate">{tEnum(c.classification)}</span>
                  <div className="h-2 rounded-sm bg-muted">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ delay: i * 0.04, duration: 0.6 }}
                      className="h-2 rounded-sm bg-primary"
                      style={{ width: `${(c.count / maxClass) * 100}%`, originX: 0 }}
                    />
                  </div>
                  <span className="text-end font-mono" dir="ltr">{c.count}</span>
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <Panel title={t("dashRecordChecks")} eyebrow={t("registrarProcedures")}>
          {isLoading ? (
            <SkeletonRows rows={9} />
          ) : (
            <ol className="divide-y divide-border">
              {d?.recordChecks.map((p) => (
                <li key={p.procedureNumber} className="grid grid-cols-[36px_1fr_auto] items-center gap-4 px-5 py-3" data-testid={`row-procedure-${p.procedureNumber}`}>
                  <span className="font-mono text-xs text-accent">{String(p.procedureNumber).padStart(2, "0")}</span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{p.procedureName}</span>
                      {PROCEDURE_GAPS[p.procedureNumber] && canOpen(PROCEDURE_GAPS[p.procedureNumber]!, operator) && (
                        <Link href={PROCEDURE_GAPS[p.procedureNumber]!} className="text-xs text-accent underline" data-testid={`link-procedure-${p.procedureNumber}`}>{t(p.procedureNumber <= 3 ? "dashShowGaps" : "dashShowRecords")}</Link>
                      )}
                    </div>
                    {p.showsProgress && p.status !== "not_applicable" && (
                    <div className="mt-1.5 flex items-center gap-3">
                      <div className="h-1 flex-1 rounded bg-muted">
                        <div className="h-1 rounded bg-accent" style={{ width: `${Math.min(100, p.completionPercent)}%` }} />
                      </div>
                      <span className="w-10 font-mono text-[11px] text-muted-foreground">{p.completionPercent.toFixed(0)}%</span>
                    </div>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">{p.notes}</p>
                  </div>
                  <div className="text-end">
                    <Pill value={p.status} />
                    <div className="mt-1 font-mono text-[10px] text-muted-foreground">{t("dashRecords", { count: p.recordCount })}</div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Panel>
        {seesAudit && (
        <Panel
          title={t("dashActivity")}
          eyebrow={t("navAudit")}
          actions={
            <Link href="/audit" className="text-xs text-accent hover:underline" data-testid="link-audit-all">
              {t("dashFullTrail")}
            </Link>
          }
        >
          {isLoading ? (
            <SkeletonRows />
          ) : d?.recentActivity.length ? (
            <ul className="relative px-5 py-4">
              <li aria-hidden="true" className="pointer-events-none absolute bottom-6 start-[24.5px] top-6 w-px bg-border" />
              {d.recentActivity.map((a) => (
                <li key={a.id} className="relative flex gap-4 py-2.5">
                  <span className="relative z-10 mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-card bg-accent ring-1 ring-accent/40" />
                  <div className="min-w-0">
                    <p className="text-sm">{a.summary}</p>
                    <p className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">
                      {a.actorName} {a.actorEmail ? `(${a.actorEmail})` : ""} : {fmtDate(a.createdAt, "d MMM, HH:mm")}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-6 text-sm text-muted-foreground">{t("dashNoActivity")}</p>
          )}
        </Panel>
        )}
      </div>
    </Page>
  );
}

function Stat({ href, label, v, loading, alert, testid }: { href: string; label: string; v?: number; loading: boolean; alert?: boolean; testid: string }) {
  return (
    <div>
      <div className="eyebrow">{label}</div>
      {loading ? (
        <Skeleton className="mt-1 h-7 w-10 bg-muted" />
      ) : (
        <Link href={href} data-testid={testid} className={`mt-1 inline-block min-w-11 font-display text-2xl underline decoration-border underline-offset-4 hover:decoration-accent ${alert ? "text-destructive" : ""}`}>
          {v}
        </Link>
      )}
    </div>
  );
}

function Ring({ pct }: { pct: number }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-28 w-28 shrink-0">
      <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90">
        <circle cx="48" cy="48" r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth="6" />
        <motion.circle
          cx="48"
          cy="48"
          r={r}
          fill="none"
          stroke="hsl(var(--accent))"
          strokeWidth="6"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - pct / 100) }}
          transition={{ duration: 1.1, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className="font-display text-2xl">
          {pct.toFixed(0)}
          <span className="text-sm text-muted-foreground">%</span>
        </span>
      </div>
    </div>
  );
}
