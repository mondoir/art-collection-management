// Recording a disposal, and what waits for a second person's confirmation.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { given, useAction } from "@/features/actions/action-dialog";
import { apiJson } from "@/components/system-ops/types";
import { say } from "@/lib/i18n/phrase";
import { errMsg, fmtDate, today } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

const METHODS = () => [["transfer", say("Transfer to another institution")], ["sale", say("Sale")], ["return", say("Return to donor / owner")], ["destruction", say("Destruction (irreparable)")]] as const;

export function useDeaccession(onDone: () => void) {
  const { ask, dialog } = useAction();
  const { settings } = useAppRuntime();
  const open = (id: number, number: string) => {
    const currency = settings?.currencyCode ?? "";
    ask({
      title: say("Record deaccession approval"),
      desc: say("Approval removes {accessionNumber} from the public catalogue. Its location stays on record until physical handover or destruction is verified.", { accessionNumber: number }),
      submit: say("Record approval"), path: `/artworks/${id}/deaccession`, method: "POST",
      fields: [
        { key: "approvedBy", label: say("Governing approval body"), required: true, value: say("Collections Committee") },
        { key: "approvalDate", label: say("Approval date"), type: "date", required: true, value: today(), max: today() },
        { key: "minuteReference", label: say("Minute / resolution reference"), required: true },
        { key: "disposalMethod", label: say("Disposal method"), type: "select", required: true, options: METHODS() },
        { key: "recipient", label: say("Recipient"), help: say("Needed for a sale, transfer or return.") },
        { key: "proceeds", label: say("Sale proceeds ({currency})", { currency }), type: "money", help: say("Sale only.") },
        { key: "reason", label: say("Reason for deaccession"), type: "textarea", required: true },
        { key: "donorRestrictions", label: say("Donor or lender restrictions checked"), type: "textarea", required: true },
        { key: "conflictDeclaration", label: say("Conflicts of interest, or none"), type: "textarea", required: true },
      ],
      body: (v) => given({ ...v, ...(v.proceeds ? { proceedsCurrency: currency } : {}) }),
      done: (result) => {
        onDone();
        return result.pendingApproval ? say("Recorded. A second person must now confirm it.") : say("Object formally deaccessioned");
      },
    });
  };
  return { open, dialog };
}

type Request = { method: string; recipient?: string; reason: string; requestedBy: string; requestedAt: string; approvedBy: string; approvalDate: string; minuteReference: string; donorRestrictions: string; conflictDeclaration: string; proceeds?: string; proceedsCurrency?: string };

export function PendingDisposal({ id, onChange }: { id: number; onChange: () => void }) {
  const { formatMoney } = useAppRuntime();
  const client = useQueryClient();
  const { ask, dialog } = useAction();
  const [error, setError] = useState("");
  const query = useQuery({ queryKey: ["disposal-request", id], queryFn: () => apiJson<{ request: Request | null; mayConfirm?: boolean }>(`/artworks/${id}/disposal-request`) });
  const request = query.data?.request;
  if (!request) return dialog || null;
  const withdraw = async () => {
    setError("");
    try {
      await apiJson(`/artworks/${id}/disposal-request`, { method: "DELETE" });
      await client.invalidateQueries();
    } catch (err) {
      setError(errMsg(err));
    }
  };
  const facts = [
    [say("Disposal method"), METHODS().find(([key]) => key === request.method)?.[1] ?? request.method],
    [say("Recipient"), request.recipient],
    [say("Sale proceeds"), request.proceeds && formatMoney(request.proceeds, request.proceedsCurrency)],
    [say("Governing approval body"), `${request.approvedBy}, ${request.minuteReference}, ${fmtDate(request.approvalDate)}`],
    [say("Reason for deaccession"), request.reason],
    [say("Donor or lender restrictions checked"), request.donorRestrictions],
    [say("Conflicts of interest, or none"), request.conflictDeclaration],
  ].filter(([, value]) => value);
  return (
    <section aria-label={say("Disposal waiting for confirmation")} className="mt-4 space-y-3 rounded-lg border border-border p-4 text-sm" data-testid="section-pending-disposal">
      <h2 className="font-semibold">{say("Disposal waiting for confirmation")}</h2>
      <p>{say("Recorded by {name}. A different Registrar or Super Admin must confirm it.", { name: request.requestedBy })}</p>
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
        {facts.map(([label, value]) => <div className="contents" key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value}</dd></div>)}
      </dl>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {query.data?.mayConfirm && (
          <Button className="min-h-11" onClick={() => ask({
            title: say("Confirm this disposal"), desc: say("You are the second person to approve it. This cannot be undone here."), submit: say("Confirm disposal"), path: `/artworks/${id}/disposal-request/confirm`, method: "POST",
            fields: [{ key: "conflictDeclaration", label: say("Conflicts of interest, or none"), type: "textarea", required: true }],
            body: (v) => ({ ...v, requestedAt: request.requestedAt }),
            done: () => { onChange(); return say("Object formally deaccessioned"); },
          })}>{say("Confirm disposal")}</Button>
        )}
        <Button variant="outline" className="min-h-11" onClick={() => void withdraw()}>{say("Withdraw request")}</Button>
      </div>
      {dialog}
    </section>
  );
}
