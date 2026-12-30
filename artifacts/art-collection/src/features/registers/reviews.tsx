import { fmtDate } from "@/lib/format";
import { say } from "@/lib/i18n/phrase";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { usePages } from "@/features/paging/use-pages";
import { useAppRuntime } from "@/lib/settings-context";

// Read when drawn, so it follows the language.
const OUTCOMES = () => [["retain", say("Retain")], ["conserve", say("Conserve")], ["research", say("Research")], ["exhibit", say("Exhibit")], ["consider_disposal", say("Consider disposal")]] as const;

export function Reviews({ list }: { list: ReturnType<typeof usePages<"collection-reviews">> }) {
  const { operator } = useAppRuntime();
  const may = Boolean(operator?.permissions.canMutateCatalogue);
  const { ask, dialog } = useAction();
  return (
    <>
      <RegisterPanel
        title={say("Collections review register")} eyebrow={say("Significance assessments and recommendations")} list={list} icon={<BookOpen className="h-6 w-6" />}
        empty={[say("No reviews"), say("Record significance assessments and what they recommend.")]} newLabel={say("New review")}
        onNew={may ? () => ask({
          title: say("New collections review"), desc: say("Set what is reviewed and how."), submit: say("Add review"), path: "/collection-reviews", method: "POST",
          fields: [
            { key: "title", label: say("Title"), required: true },
            { key: "scope", label: say("Scope"), required: true },
            { key: "criteriaMethodology", label: say("Criteria and method"), type: "textarea", required: true },
          ],
          body: given, done: say("Review added"),
        }) : undefined}
      >
        {list.pageItems.map((r) => {
          const id = String(r.id), number = String(r.reviewNumber), status = String(r.status);
          return (
            <RegisterRow key={id} status={status} meta={<bdi>{number} · {fmtDate(String(r.reviewDate))} · {String(r.assessorName)}</bdi>} title={<>{String(r.title)} ({String(r.scope)})</>}
              detail={[String(r.criteriaMethodology), status === "completed" ? say("Recommendation: {value}", { value: String(r.recommendation).replace("_", " ") }) : "", r.significanceSummary ? String(r.significanceSummary) : ""].filter(Boolean).join("\n")}>
              {may && status === "planned" && (
                <Button size="sm" variant="outline" onClick={() => ask({ title: say("Start {number}", { number: number }), desc: say("Marks the review as under way."), submit: say("Start"), path: `/collection-reviews/${id}`, body: () => ({ status: "in_progress" }), done: say("Review started") })}>{say("Start")}</Button>
              )}
              {may && ["planned", "in_progress"].includes(status) && (
                <>
                  <Button size="sm" variant="outline" onClick={() => ask({
                    title: say("Complete {number}", { number: number }), desc: say("A completed review cannot be changed."), submit: say("Complete review"), path: `/collection-reviews/${id}`,
                    fields: [
                      { key: "recommendation", label: say("Recommendation"), type: "select", options: OUTCOMES() },
                      { key: "significanceSummary", label: say("Findings"), type: "textarea", required: true },
                      { key: "actionOwner", label: say("Who acts on it") },
                      { key: "dueDate", label: say("Action due"), type: "date" },
                    ],
                    body: (v) => given({ ...v, status: "completed" }), done: say("Review completed"),
                  })}>{say("Complete")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => ask({ title: say("Cancel {number}", { number: number }), desc: say("A cancelled review cannot be reopened."), submit: say("Cancel review"), path: `/collection-reviews/${id}`, body: () => ({ status: "cancelled" }), done: say("Review cancelled") })}>{say("Cancel review")}</Button>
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
