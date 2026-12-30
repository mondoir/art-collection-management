import { say } from "@/lib/i18n/phrase";
import { Link } from "wouter";
import { FileSignature } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { Lists } from "@/features/paging/pages";
import type { usePages } from "@/features/paging/use-pages";
import { fmtDate, today } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

type Acquisition = Lists["acquisitions"];
// Read when drawn, so it follows the language.
const METHODS = () => [["purchase", say("Purchase")], ["gift", say("Gift / Donation")], ["bequest", say("Bequest")], ["transfer", say("Transfer")]] as const;

const stage = (a: Acquisition) =>
  a.status === "proposed" ? say("Awaiting independent approval")
  : a.status === "approved" ? say("Approved. Proof of title not yet provided")
  : a.status === "title_evidenced" ? say("Proof of title filed. Ready for an accession number")
  : a.status === "rejected" ? `Rejected${(a as { rejectedBy?: string }).rejectedBy ? ` by ${(a as { rejectedBy?: string }).rejectedBy}` : ""}`
  : say("Accessioned");

export function Acquisitions({ list }: { list: ReturnType<typeof usePages<"acquisitions">> }) {
  const { operator, tEnum } = useAppRuntime();
  const may = Boolean(operator?.permissions.canManageLoans);
  const mayDecide = operator?.user.role === "super_admin" || operator?.user.role === "registrar";
  const { ask, dialog } = useAction();
  const path = (a: Acquisition) => `/acquisitions/${a.id}`;
  return (
    <>
      <RegisterPanel
        title={say("Acquisition proposals and proof of title")} eyebrow={say("Required before permanent accessioning")} list={list} icon={<FileSignature className="h-6 w-6" />}
        empty={[say("No acquisition proposals yet"), say("A proposal records approval and proof of title before a number is allocated.")]}
        newLabel={say("New proposal")}
        onNew={may ? () => ask({
          title: say("New acquisition proposal"), desc: say("Someone other than you must approve it."), submit: say("Log proposal"), path: "/acquisitions", method: "POST",
          fields: [
            { key: "objectSummary", label: say("Object or proposed title"), required: true },
            { key: "acquisitionMethod", label: say("Method"), type: "select", options: METHODS() },
            { key: "donorTerms", label: say("Donor or vendor terms"), type: "textarea" },
          ],
          body: given, done: say("Proposal logged"),
        }) : undefined}
      >
        {list.pageItems.map((a) => (
          <RegisterRow key={a.id} status={a.status} meta={<bdi>{a.proposalNumber} · {tEnum(a.acquisitionMethod)}</bdi>} title={a.objectSummary}
            detail={[stage(a), a.approvedBy && say("Approved by {approvedBy} on {approvalDate}", { approvedBy: a.approvedBy, approvalDate: fmtDate(a.approvalDate) }), a.titleDocumentType && `${a.titleDocumentType} ${(a as { titleDocumentRef?: string }).titleDocumentRef ?? ""} dated ${fmtDate(a.titleTransferDate)}`].filter(Boolean).join("\n")}>
            {may && mayDecide && a.status === "proposed" && (
              <Button size="sm" variant="outline" onClick={() => ask({ title: say("Approve {proposalNumber}", { proposalNumber: a.proposalNumber }), desc: say("You confirm that \"{objectSummary}\" may be acquired. Your name is recorded.", { objectSummary: a.objectSummary }), submit: say("Approve"), path: path(a), body: () => ({ status: "approved" }), done: say("Approved {proposalNumber}", { proposalNumber: a.proposalNumber }) })}>{say("Approve")}</Button>
            )}
            {may && a.status === "approved" && (
              <Button size="sm" variant="outline" onClick={() => ask({
                title: say("Proof of title for {proposalNumber}", { proposalNumber: a.proposalNumber }), desc: a.objectSummary, submit: say("File proof of title"), path: path(a),
                fields: [
                  { key: "titleDocumentType", label: say("Document type"), required: true, help: say("For example a signed deed of gift or a paid invoice.") },
                  { key: "titleDocumentRef", label: say("Document reference"), required: true },
                  { key: "titleTransferDate", label: say("Date title passed"), type: "date", required: true, max: today() },
                ],
                body: (v) => ({ ...v, status: "title_evidenced" }), done: say("Proof of title filed for {proposalNumber}", { proposalNumber: a.proposalNumber }),
              })}>{say("File proof of title")}</Button>
            )}
            {may && a.status === "title_evidenced" && (
              <Button size="sm" onClick={() => ask({
                title: say("Allocate an accession number to {proposalNumber}", { proposalNumber: a.proposalNumber }), desc: say("The number is permanent and the object joins the permanent collection. This cannot be undone."), submit: say("Allocate number"), path: `${path(a)}/accession`, method: "POST",
                fields: a.artworkId ? [] : [
                  { key: "title", label: say("Title"), required: true, value: a.objectSummary },
                  { key: "artistMaker", label: say("Artist or maker"), required: true },
                  { key: "classification", label: say("Classification"), required: true },
                  { key: "mediumMaterials", label: say("Medium and materials"), required: true },
                ],
                body: given, done: (result) => say("Accessioned as {accessionNumber}", { accessionNumber: result.accessionNumber }),
              })}>{say("Allocate accession number")}</Button>
            )}
            {may && ["approved", "title_evidenced"].includes(a.status) && (
              <Button size="sm" variant="ghost" onClick={() => ask({ title: say("Reopen {proposalNumber}", { proposalNumber: a.proposalNumber }), desc: say("The approval is cleared and someone else must approve again."), submit: say("Reopen"), path: path(a), body: () => ({ status: "proposed" }), done: say("Returned to proposed") })}>{say("Amend")}</Button>
            )}
            {may && !["rejected", "accessioned"].includes(a.status) && (
              <Button size="sm" variant="ghost" onClick={() => ask({ title: say("Reject {proposalNumber}", { proposalNumber: a.proposalNumber }), desc: say("The proposal is closed for good."), submit: say("Reject proposal"), path: path(a), body: () => ({ status: "rejected" }), done: say("Proposal rejected") })}>{say("Reject")}</Button>
            )}
            {a.artworkId && <Link href={`/catalogue/${a.artworkId}`} className="text-xs text-accent underline">{say("Open object")}</Link>}
          </RegisterRow>
        ))}
      </RegisterPanel>
      {dialog}
    </>
  );
}
