import { say } from "@/lib/i18n/phrase";
import { BookOpen, CalendarClock, Camera, FileWarning, ShieldCheck, Siren, Truck, Wrench } from "lucide-react";
import { Page, PageHeader } from "@/components/kit";
import { ListFooter } from "@/components/table-controls";
import { Button } from "@/components/ui/button";
import { Claims } from "@/features/claims/claims";
import { Shipments } from "@/features/transport/shipments";
import { usePages } from "@/features/paging/use-pages";
import { EmergencyPlans } from "@/features/registers/emergency";
import { InsurancePanel } from "@/features/registers/insurance-panel";
import { Reproductions } from "@/features/registers/reproductions";
import { Reviews } from "@/features/registers/reviews";
import { Treatments } from "@/features/registers/treatments";
import { Uses } from "@/features/registers/uses";
import { useAppRuntime } from "@/lib/settings-context";
import { useHistoryState } from "@/lib/use-history-state";

type Tab = "uses" | "reviews" | "treatments" | "insurance" | "claims" | "shipments" | "emergency" | "reproductions";

export default function InstitutionalRegistersPage() {
  const { t, operator } = useAppRuntime();
  const insured = Boolean(operator?.permissions.canViewValuations);
  const staff = operator?.user.role !== "viewer";
  const [tab, setTab] = useHistoryState<Tab>("registers.tab", "uses");
  const lists = {
    uses: usePages("collection-uses"),
    reviews: usePages("collection-reviews"),
    treatments: usePages("conservation-treatments"),
    insurance: usePages("insurance-policies", {}, insured),
    claims: usePages("insurance-claims", {}, insured),
    shipments: usePages("shipments", {}, staff),
    emergency: usePages("emergency-plans", {}, staff),
    reproductions: usePages("reproductions"),
  };
  const tabs = [
    { id: "uses", label: say("Use of Collections"), icon: CalendarClock },
    { id: "reviews", label: say("Collections Review"), icon: BookOpen },
    { id: "treatments", label: say("Conservation Treatments"), icon: Wrench },
    { id: "insurance", label: say("Insurance Policies"), icon: ShieldCheck },
    { id: "claims", label: say("Insurance claims"), icon: FileWarning },
    { id: "shipments", label: say("Shipments"), icon: Truck },
    { id: "emergency", label: say("Emergency Plans"), icon: Siren },
    { id: "reproductions", label: say("Reproductions"), icon: Camera },
  ] as const;
  // Insurance terms are financial, and are only for those who may see values.
  const shown = tabs.filter((item) => ((item.id !== "insurance" && item.id !== "claims") || insured) && ((item.id !== "emergency" && item.id !== "shipments") || staff));
  return (
    <Page>
      <PageHeader eyebrow={t("regEyebrow")} title={t("regTitle")} desc={t("regDesc")} />
      <div className="mb-5 flex flex-wrap gap-2 border-b border-border pb-3">
        {shown.map((item) => (
          <Button key={item.id} size="sm" variant={tab === item.id ? "default" : "outline"} aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>
            <item.icon className="me-1.5 h-3.5 w-3.5" />
            {item.label}
            <span className="ms-2 font-mono text-[11px] opacity-70">{lists[item.id].totalItems}</span>
          </Button>
        ))}
      </div>
      {tab === "uses" && <Uses list={lists.uses} />}
      {tab === "reviews" && <Reviews list={lists.reviews} />}
      {tab === "treatments" && <Treatments list={lists.treatments} />}
      {tab === "insurance" && insured && <InsurancePanel list={lists.insurance} />}
      {tab === "claims" && insured && <Claims list={lists.claims} />}
      {tab === "shipments" && staff && <Shipments list={lists.shipments} />}
      {tab === "emergency" && staff && <EmergencyPlans list={lists.emergency} />}
      {tab === "reproductions" && <Reproductions list={lists.reproductions} />}
      <ListFooter list={lists[tab]} />
    </Page>
  );
}
