import { say } from "@/lib/i18n/phrase";
import { Link, useLocation } from "wouter";
import { useAppRuntime } from "@/lib/settings-context";
import { ArrowLeft } from "lucide-react";
import { Mark } from "@/components/brand-mark";

// A mistyped or expired address under one of these leads back to its list.
const LISTS = {
  catalogue: "navCatalogue", loans: "navLoans", locations: "navLocations", condition: "navCondition", valuations: "navValuations",
  governance: "navGovernance", registers: "navRegisters", reports: "navReports", settings: "navSettings", users: "navUsers",
} as const;

export default function NotFound() {
  const { t } = useAppRuntime();
  const [location] = useLocation();
  const section = location.split("/")[1] as keyof typeof LISTS;
  const list = Object.hasOwn(LISTS, section) ? section : null;
  return (
    <div className="min-h-[75dvh] flex items-center justify-center p-6">
      <div className="w-full max-w-md border border-border bg-card p-8 text-center space-y-5 shadow-sm">
        <div className="inline-flex items-center gap-3 justify-center">
          <div className="rounded bg-sidebar p-1.5 text-sidebar-foreground">
            <Mark className="h-8 w-8" />
          </div>
          <div className="text-start leading-none">
            <div className="font-display text-xl text-foreground">Mondoir</div>
            <div className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.18em] text-muted-foreground">{say("Collection Manager")}</div>
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-5">
          <div className="font-mono text-xs uppercase tracking-[0.2em] text-accent">404</div>
          <h1 className="font-display text-3xl text-foreground">{t("nfTitle")}</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            {t("nfBody")}
          </p>
        </div>

        <div className="pt-1">
          <Link
            href={list ? `/${list}` : "/"}
            className="inline-flex items-center gap-2 rounded bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" /> {list ? t("nfBackTo", { page: t(LISTS[list]) }) : t("returnToOverview")}
          </Link>
        </div>
      </div>
    </div>
  );
}
