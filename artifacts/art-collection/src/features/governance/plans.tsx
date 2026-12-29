import { say } from "@/lib/i18n/phrase";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { usePages } from "@/features/paging/use-pages";
import { useAppRuntime } from "@/lib/settings-context";

const PROCEDURES = ["Cataloguing", "Inventory", "Object Entry", "Acquisition", "Location & Movement", "Condition Checking", "Rights Management"].map((p) => [p, p] as const);
// Read when drawn, so it follows the language.
const STATES = () => [["planned", say("Planned")], ["in_progress", say("In progress")], ["completed", say("Completed")]] as const;

export function Plans({ list }: { list: ReturnType<typeof usePages<"documentation-plans">> }) {
  const { operator } = useAppRuntime();
  const may = Boolean(operator?.permissions.canMutateCatalogue);
  const { ask, dialog } = useAction();
  return (
    <>
      <RegisterPanel
        title={say("Documentation plan objectives")} eyebrow={say("Backlog targets and progress reviews")} list={list} icon={<CalendarRange className="h-6 w-6" />}
        empty={[say("No documentation plan objectives"), say("Record backlog and documentation targets here.")]} newLabel={say("New objective")}
        onNew={may ? () => ask({
          title: say("New objective"), desc: say("Say what will be done and how much of it."), submit: say("Add objective"), path: "/documentation-plans", method: "POST",
          fields: [
            { key: "targetProcedure", label: say("Procedure"), type: "select", options: PROCEDURES },
            { key: "title", label: say("Title"), required: true },
            { key: "objective", label: say("Measurable scope and target"), type: "textarea", required: true },
            { key: "targetDate", label: say("Target date"), type: "date" },
          ],
          body: given, done: say("Objective added"),
        }) : undefined}
      >
        {list.pageItems.map((p) => (
          <RegisterRow key={p.id} status={p.status} statusLabel={`${p.status.replace("_", " ")} (${p.progressPercent}%)`} meta={<bdi>{p.targetProcedure} · {p.ownerName}</bdi>} title={p.title}
            detail={[p.objective, (p as { reviewNotes?: string }).reviewNotes].filter(Boolean).join("\n")}>
            {may && p.status !== "completed" && (
              <Button size="sm" variant="outline" onClick={() => ask({
                title: say("Progress on {title}", { title: p.title }), desc: say("The review is dated today."), submit: say("Save progress"), path: `/documentation-plans/${p.id}`,
                fields: [
                  { key: "status", label: say("Status"), type: "select", options: STATES(), value: p.status },
                  { key: "progressPercent", label: say("Percent done"), type: "number", required: true, value: String(p.progressPercent), min: "0", max: "100" },
                  { key: "reviewNotes", label: say("What was reviewed"), type: "textarea", required: true },
                ],
                body: (v) => ({ ...v, progressPercent: Number(v.progressPercent) }), done: say("Progress saved"),
              })}>{say("Record progress")}</Button>
            )}
          </RegisterRow>
        ))}
      </RegisterPanel>
      {dialog}
    </>
  );
}
