import { say } from "@/lib/i18n/phrase";
import { Link } from "wouter";
import { Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { usePages } from "@/features/paging/use-pages";
import { fmtDate, today } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

export function Treatments({ list }: { list: ReturnType<typeof usePages<"conservation-treatments">> }) {
  const { operator, formatMoney } = useAppRuntime();
  const may = Boolean(operator?.permissions.canLogCondition);
  const { ask, dialog } = useAction();
  return (
    <>
      <RegisterPanel
        title={say("Conservation treatments")} eyebrow={say("Authorised, carried out and concluded")} list={list} icon={<Wrench className="h-6 w-6" />}
        empty={[say("No treatments"), say("Propose a treatment, have it authorised and record its outcome.")]} newLabel={say("Propose treatment")}
        onNew={may ? () => ask({
          title: say("Propose a treatment"), desc: say("Someone other than you must authorise it."), submit: say("Propose"), path: "/conservation-treatments", method: "POST",
          fields: [
            { key: "artworkId", label: say("Object"), type: "artwork", required: true },
            { key: "practitionerName", label: say("Conservator"), required: true },
            { key: "methodAndMaterials", label: say("Method and materials"), type: "textarea", required: true },
          ],
          body: (v) => given({ ...v, artworkId: Number(v.artworkId) }), done: say("Treatment proposed"),
        }) : undefined}
      >
        {list.pageItems.map((tr) => {
          const id = String(tr.id), number = String(tr.treatmentNumber), status = String(tr.status), path = `/conservation-treatments/${id}`;
          return (
            <RegisterRow key={id} status={status} meta={<bdi>{number} · {String(tr.practitionerName)}</bdi>} title={String(tr.methodAndMaterials)}
              detail={<>
                <Link href={`/catalogue/${tr.artworkId}`} className="text-accent underline">{String(tr.artworkLabel ?? say("Open object"))}</Link>
                {[tr.authorizedBy && say("Authorised by {authorizedBy}", { authorizedBy: tr.authorizedBy }), tr.startDate && say("Started {startDate}", { startDate: fmtDate(String(tr.startDate)) }), tr.outcomeNotes && say("Outcome on {completionDate}: {outcomeNotes}", { completionDate: fmtDate(String(tr.completionDate)), outcomeNotes: tr.outcomeNotes })].filter(Boolean).map((line) => `\n${line}`).join("")}
                {operator?.permissions.canViewValuations && tr.costAmount != null && <>{" "}{say("Cost:")}{" "}<bdi>{formatMoney(String(tr.costAmount), String(tr.currency ?? ""))}</bdi></>}
              </>}>
              {may && status === "proposed" && (
                <Button size="sm" variant="outline" onClick={() => ask({ title: say("Authorise {number}", { number: number }), desc: say("Your name is recorded as authoriser."), submit: say("Authorise"), path, body: () => ({ status: "authorized" }), done: say("Treatment authorised") })}>{say("Authorise")}</Button>
              )}
              {may && status === "authorized" && (
                <Button size="sm" variant="outline" onClick={() => ask({ title: say("Start {number}", { number: number }), desc: say("Record when work began."), submit: say("Start"), path, fields: [{ key: "startDate", label: say("Start date"), type: "date", required: true, value: today(), max: today() }], body: (v) => ({ ...v, status: "in_progress" }), done: say("Treatment started") })}>{say("Start")}</Button>
              )}
              {may && status === "in_progress" && (
                <Button size="sm" variant="outline" onClick={() => ask({
                  title: say("Complete {number}", { number: number }), desc: say("A completed treatment cannot be changed."), submit: say("Complete treatment"), path,
                  fields: [
                    { key: "completionDate", label: say("Completion date"), type: "date", required: true, value: today(), min: String(tr.startDate ?? ""), max: today() },
                    { key: "outcomeNotes", label: say("Outcome and stability"), type: "textarea", required: true },
                    { key: "nextReviewDate", label: say("Look again on"), type: "date" },
                  ],
                  body: (v) => given({ ...v, status: "completed" }), done: say("Treatment completed"),
                })}>{say("Complete")}</Button>
              )}
              {may && ["proposed", "authorized", "in_progress"].includes(status) && (
                <Button size="sm" variant="ghost" onClick={() => ask({ title: say("Cancel {number}", { number: number }), desc: say("A cancelled treatment cannot be reopened."), submit: say("Cancel treatment"), path, body: () => ({ status: "cancelled" }), done: say("Treatment cancelled") })}>{say("Cancel treatment")}</Button>
              )}
            </RegisterRow>
          );
        })}
      </RegisterPanel>
      {dialog}
    </>
  );
}
