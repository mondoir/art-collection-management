import { say } from "@/lib/i18n/phrase";
import { Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { usePages } from "@/features/paging/use-pages";
import { fmtDate, today } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

export function EmergencyPlans({ list }: { list: ReturnType<typeof usePages<"emergency-plans">> }) {
  const { operator } = useAppRuntime();
  const may = Boolean(operator?.permissions.canMutateCatalogue);
  const { ask, dialog } = useAction();
  return (
    <>
      <RegisterPanel
        title={say("Emergency and salvage plans")} eyebrow={say("Risks, salvage instructions and drills")} list={list} icon={<Siren className="h-6 w-6" />}
        empty={[say("No emergency plans"), say("Record risks and salvage priorities for each location.")]} newLabel={say("New plan")}
        onNew={may ? () => ask({
          title: say("New emergency plan"), desc: say("Write what a person on site must do."), submit: say("Register plan"), path: "/emergency-plans", method: "POST",
          fields: [
            { key: "planCode", label: say("Plan code"), required: true },
            { key: "title", label: say("Title"), required: true },
            { key: "locationId", label: say("Location"), type: "location" },
            { key: "riskAssessmentSummary", label: say("Risk assessment"), type: "textarea", required: true },
            { key: "salvageInstructions", label: say("Salvage and evacuation"), type: "textarea", required: true },
          ],
          body: (v) => given({ ...v, locationId: v.locationId ? Number(v.locationId) : "" }), done: say("Plan registered"),
        }) : undefined}
      >
        {list.pageItems.map((e) => {
          const id = String(e.id), code = String(e.planCode), status = String(e.status), path = `/emergency-plans/${id}`;
          return (
            <RegisterRow key={id} status={status} meta={<bdi>{code} · v{String(e.version)} · {String(e.ownerName)}{e.lastDrillDate ? say(" · Last drill {value}", { value: fmtDate(String(e.lastDrillDate)) }) : say(" · No drill recorded")}</bdi>}
              title={String(e.title)} detail={String(e.salvageInstructions)}>
              {may && status === "active" && (
                <>
                  <Button size="sm" variant="outline" onClick={() => ask({ title: say("Record a drill for {code}", { code: code }), desc: say("Enter the day the drill was held."), submit: say("Record drill"), path, fields: [{ key: "lastDrillDate", label: say("Drill date"), type: "date", required: true, max: today() }, { key: "nextReviewDate", label: say("Next review"), type: "date" }], body: given, done: say("Drill recorded") })}>{say("Record drill")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => ask({ title: say("Supersede {code}", { code: code }), desc: say("This plan stops being the one to follow. Register its replacement first."), submit: say("Supersede plan"), path, body: () => ({ status: "superseded" }), done: say("Plan superseded") })}>{say("Supersede")}</Button>
                </>
              )}
            </RegisterRow>
          );
        })}
      </RegisterPanel>
      {dialog}
    </>
  );
}
