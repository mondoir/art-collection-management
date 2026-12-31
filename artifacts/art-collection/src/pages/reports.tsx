import { locationLabel } from "@/lib/location-label";
import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import { useListLocations } from "@workspace/api-client-react";
import { Page, PageHeader, Panel, Field } from "@/components/kit";
import { CollectionDownloads } from "@/features/exports/collection-downloads";
import { ReportCard } from "@/features/reports/report-card";
import { REPORTS } from "@/features/reports/definitions";
import type { ReportContext } from "@/features/reports/report";
import { useAppRuntime } from "@/lib/settings-context";
import { ARTWORK_STATUSES } from "@/lib/format";

const API = `${import.meta.env.BASE_URL}api`.replace(/\/\/api$/, "/api");

export default function Reports() {
  const { settings, formatMoney, t, tEnum, operator } = useAppRuntime();
  const places = useListLocations();
  const locations = places.data ?? [];
  const [statusFilter, setStatusFilter] = useState("all");
  const [locationFilter, setLocationFilter] = useState("all");
  const context: ReportContext = {
    filters: { status: statusFilter, locationId: locationFilter },
    currency: settings?.currencyCode ?? "",
    taxLabel: settings?.taxLabel || "Tax",
    money: formatMoney,
  };
  // The same permissions the server applies to each ledger.
  const mayRead = (ledger: string) =>
    ledger === "valuations" ? Boolean(operator?.permissions.canViewValuations) : ledger === "audit-logs" ? Boolean(operator?.permissions.canViewAuditLogs) : true;
  return (
    <Page>
      <PageHeader
        eyebrow={t("repEyebrow")}
        title={t("repTitle")}
        desc={t("repDesc")}
        actions={operator?.permissions.canManageSettings ? <CollectionDownloads api={API} /> : undefined}
      />

      <Panel className="mb-6" eyebrow={say("Scope Filters (Applies to Accession & Inventory Reports)")} title={say("Filter report scope")}>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label={say("Object status filter")}>
            <select className="inp" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} data-testid="select-report-status">
              <option value="all">{say("All statuses")}</option>
              {ARTWORK_STATUSES.map((status) => <option key={status} value={status}>{tEnum(status)}</option>)}
            </select>
          </Field>
          <Field label={say("Current location filter")}>
            <select className="inp" value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)} data-testid="select-report-location">
              <option value="all">{say("All registered locations ({length})", { length: locations.length })}</option>
              {locations.map((l) => (
                <option key={l.id} value={String(l.id)}>
                  {locationLabel(l)}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Panel>

      {places.isError && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {t("catLocationsFailed")} <button type="button" className="underline" onClick={() => void places.refetch()}>{t("retry")}</button>
        </p>
      )}
      <div className="grid gap-5 md:grid-cols-2">
        {REPORTS.filter((report) => report.counts(context).every((count) => mayRead(count.ledger))).map((report) => (
          <ReportCard
            key={report.id}
            report={report}
            context={context}
            organization={settings?.organizationName ?? "Mondoir Collection Manager"}
          />
        ))}
      </div>
    </Page>
  );
}
