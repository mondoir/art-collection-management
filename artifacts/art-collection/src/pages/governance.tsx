import { say } from "@/lib/i18n/phrase";
import { AlertTriangle, CalendarRange, ClipboardCheck, FileSignature } from "lucide-react";
import { Page, PageHeader } from "@/components/kit";
import { ListFooter } from "@/components/table-controls";
import { Button } from "@/components/ui/button";
import { Acquisitions } from "@/features/governance/acquisitions";
import { Incidents } from "@/features/governance/incidents";
import { LocationAudits } from "@/features/governance/location-audits";
import { Plans } from "@/features/governance/plans";
import { usePages } from "@/features/paging/use-pages";
import { useAppRuntime } from "@/lib/settings-context";
import { useHistoryState } from "@/lib/use-history-state";

type Tab = "acquisitions" | "audits" | "plans" | "incidents";

export default function GovernancePage() {
  const { t, operator } = useAppRuntime();
  const staff = operator?.user.role !== "viewer";
  const [tab, setTab] = useHistoryState<Tab>("governance.tab", "acquisitions");
  const lists = {
    acquisitions: usePages("acquisitions"),
    audits: usePages("location-audits"),
    plans: usePages("documentation-plans"),
    incidents: usePages("incidents", {}, staff),
  };
  const tabs = [
    { id: "acquisitions", label: say("Acquisitions & Title"), icon: FileSignature },
    { id: "audits", label: say("Location Audits"), icon: ClipboardCheck },
    { id: "plans", label: say("Documentation Plan"), icon: CalendarRange },
    { id: "incidents", label: say("Damage & Loss"), icon: AlertTriangle },
  ] as const;
  return (
    <Page>
      <PageHeader eyebrow={t("govEyebrow")} title={t("govTitle")} desc={t("govDesc")} />
      <div className="mb-5 flex flex-wrap gap-2 border-b border-border pb-3">
        {tabs.filter((item) => staff || item.id !== "incidents").map((item) => (
          <Button key={item.id} size="sm" variant={tab === item.id ? "default" : "outline"} aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>
            <item.icon className="me-1.5 h-3.5 w-3.5" />
            {item.label}
            <span className="ms-2 font-mono text-[11px] opacity-70">{lists[item.id].totalItems}</span>
          </Button>
        ))}
      </div>
      {tab === "acquisitions" && <Acquisitions list={lists.acquisitions} />}
      {tab === "audits" && <LocationAudits list={lists.audits} />}
      {tab === "plans" && <Plans list={lists.plans} />}
      {tab === "incidents" && staff && <Incidents list={lists.incidents} />}
      <ListFooter list={lists[tab]} />
    </Page>
  );
}
