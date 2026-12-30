import { say } from "@/lib/i18n/phrase";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { usePages } from "@/features/paging/use-pages";
import { fmtDate, today } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

// Read when drawn, so it follows the language.
const TYPES = () => [["damage", say("Damage")], ["loss", say("Loss / Missing")], ["theft", say("Theft")], ["environmental", say("Environmental")], ["near_miss", say("Near miss")]] as const;

export function Incidents({ list }: { list: ReturnType<typeof usePages<"incidents">> }) {
  const { operator, tEnum } = useAppRuntime();
  const may = Boolean(operator?.permissions.canLogCondition);
  const { ask, dialog } = useAction();
  return (
    <>
      <RegisterPanel
        title={say("Damage and loss incidents")} eyebrow={say("Circumstances, notifications and follow-up")} list={list} icon={<AlertTriangle className="h-6 w-6" />}
        empty={[say("No incidents logged"), say("Damage, loss, theft and environmental incidents are recorded here.")]} newLabel={say("Log incident")}
        onNew={may ? () => ask({
          title: say("Log an incident"), desc: say("Record what happened and what was done at once."), submit: say("Log incident"), path: "/incidents", method: "POST",
          fields: [
            { key: "incidentType", label: say("Type"), type: "select", options: TYPES() },
            { key: "discoveredDate", label: say("Date discovered"), type: "date", required: true, value: today(), max: today() },
            { key: "artworkId", label: say("Object"), type: "artwork" },
            { key: "circumstances", label: say("Circumstances"), type: "textarea", required: true },
            { key: "immediateAction", label: say("Immediate action"), type: "textarea" },
          ],
          body: (v) => given({ ...v, artworkId: v.artworkId ? Number(v.artworkId) : "" }), done: say("Incident logged"),
        }) : undefined}
      >
        {list.pageItems.map((i) => {
          const more = i as typeof i & { immediateAction?: string; policeRef?: string; insuranceClaimRef?: string; artworkId?: number };
          const step = (status: "investigating" | "resolved", label: string) => (
            <Button size="sm" variant="outline" onClick={() => ask({
              title: `${label} ${i.incidentNumber}`, desc: status === "resolved" ? say("A resolved incident cannot be changed again.") : i.circumstances, submit: label, path: `/incidents/${i.id}`,
              fields: [
                { key: "note", label: status === "resolved" ? say("Outcome and corrective action") : say("What is being done"), type: "textarea", required: true },
                { key: "policeRef", label: say("Police reference"), value: more.policeRef ?? "" },
                { key: "insuranceClaimRef", label: say("Insurance claim reference"), value: more.insuranceClaimRef ?? "" },
                { key: "ownerNotifiedAt", label: say("Owner told on"), type: "date", max: today() },
              ],
              body: (v) => given({ ...v, status }), done: say("Incident updated"),
            })}>{label}</Button>
          );
          return (
            <RegisterRow key={i.id} status={i.status} meta={<bdi>{i.incidentNumber} · {fmtDate(i.discoveredDate)} · {tEnum(i.incidentType)}</bdi>} title={i.circumstances}
              detail={[say("Reported by {discoveredBy}", { discoveredBy: i.discoveredBy }), more.immediateAction, more.policeRef && say("Police {policeRef}", { policeRef: more.policeRef }), more.insuranceClaimRef && say("Claim {insuranceClaimRef}", { insuranceClaimRef: more.insuranceClaimRef })].filter(Boolean).join("\n")}>
              {may && i.status === "open" && step("investigating", say("Investigate"))}
              {may && i.status !== "resolved" && step("resolved", say("Resolve"))}
            </RegisterRow>
          );
        })}
      </RegisterPanel>
      {dialog}
    </>
  );
}
