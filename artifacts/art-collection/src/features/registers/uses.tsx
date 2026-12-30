import { say } from "@/lib/i18n/phrase";
import { Link } from "wouter";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { usePages } from "@/features/paging/use-pages";
import { fmtDate, today } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

// Read when drawn, so it follows the language.
const TYPES = () => [["exhibition", say("Internal exhibition")], ["research", say("Scholarly research")], ["photography", say("Photography / filming")], ["handling", say("Study / handling")], ["publication", say("Publication")]] as const;

export function Uses({ list }: { list: ReturnType<typeof usePages<"collection-uses">> }) {
  const { operator, tEnum } = useAppRuntime();
  const may = Boolean(operator?.permissions.canMutateCatalogue);
  const { ask, dialog } = useAction();
  return (
    <>
      <RegisterPanel
        title={say("Use of collections bookings")} eyebrow={say("Checked against loans and other bookings")} list={list} icon={<CalendarClock className="h-6 w-6" />}
        empty={[say("No use bookings"), say("Book an object for exhibition, research, handling or photography.")]} newLabel={say("New booking")}
        onNew={may ? () => ask({
          title: say("Book a use"), desc: say("Someone other than you must approve it."), submit: say("Book use"), path: "/collection-uses", method: "POST",
          fields: [
            { key: "artworkId", label: say("Object"), type: "artwork", required: true },
            { key: "useType", label: say("Use"), type: "select", options: TYPES() },
            { key: "requesterName", label: say("Requested by"), required: true },
            { key: "purpose", label: say("Purpose or exhibition"), required: true },
            { key: "startDate", label: say("Start date"), type: "date", required: true, value: today() },
            { key: "endDate", label: say("End date"), type: "date", required: true },
            { key: "restrictions", label: say("Restrictions"), type: "textarea" },
          ],
          body: (v) => given({ ...v, artworkId: Number(v.artworkId) }), done: say("Booking logged"),
        }) : undefined}
      >
        {list.pageItems.map((u) => {
          const id = String(u.id), number = String(u.useNumber), status = String(u.status);
          const move = (label: string, next: string, desc: string) => (
            <Button size="sm" variant={next === "cancelled" ? "ghost" : "outline"} onClick={() => ask({
              title: `${label} ${number}`, desc, submit: label, path: `/collection-uses/${id}`,
              fields: next === "completed" ? [{ key: "outputNotes", label: say("What the use produced"), type: "textarea", required: true }] : [],
              body: (v) => given({ ...v, status: next }), done: say("{number} updated", { number: number }),
            })}>{label}</Button>
          );
          return (
            <RegisterRow key={id} status={status} meta={<bdi>{number} · {tEnum(String(u.useType))} · {fmtDate(String(u.startDate))}{" "}{say("to")}{" "}{fmtDate(String(u.endDate))}</bdi>}
              title={<>{String(u.purpose)} ({String(u.requesterName)})</>}
              detail={<><Link href={`/catalogue/${u.artworkId}`} className="text-accent underline">{String(u.artworkLabel ?? say("Open object"))}</Link>{u.approvedBy ? say("\nApproved by {approvedBy}", { approvedBy: u.approvedBy }) : ""}{u.outputNotes ? `\n${u.outputNotes}` : ""}</>}>
              {may && status === "requested" && move(say("Approve"), "approved", say("Your name is recorded as approver."))}
              {may && status === "approved" && move(say("Start"), "in_progress", say("Confirms the object is here and now being used."))}
              {may && status === "in_progress" && move(say("Complete"), "completed", say("Closes the booking."))}
              {may && ["requested", "approved", "in_progress"].includes(status) && move(say("Cancel booking"), "cancelled", "A cancelled booking cannot be reopened.")}
            </RegisterRow>
          );
        })}
      </RegisterPanel>
      {dialog}
    </>
  );
}
