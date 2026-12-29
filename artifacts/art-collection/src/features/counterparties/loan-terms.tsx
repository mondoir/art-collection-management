import { useState } from "react";
import { useIdentifyLoanCounterparty, type LoanRecord } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/kit";
import { useRefresh } from "@/lib/use-refresh";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/format";
import { say } from "@/lib/i18n/phrase";
import { PartyField } from "./party-field";
import { noParty } from "./party";

/**
 * Who this loan is with and where its works will be. It changes this loan only,
 * never the party's record. The version read when the form opened is sent, so a
 * change made meanwhile is not overwritten.
 */
export function LoanTerms({ loan, partyName, onClose }: { loan: LoanRecord; partyName: string; onClose: () => void }) {
  const [version] = useState(loan.updatedAt);
  const [choice, setChoice] = useState(loan.counterpartyId ? { ...noParty(partyName), counterpartyId: String(loan.counterpartyId) } : noParty(loan.institutionName));
  const [site, setSite] = useState(loan.counterpartySite ?? "");
  const [reason, setReason] = useState("");
  const identify = useIdentifyLoanCounterparty();
  const refresh = useRefresh();
  const { toast } = useToast();
  return (
    <form className="mt-3 grid gap-3 sm:grid-cols-2" data-testid="form-loan-terms" onSubmit={(e) => {
      e.preventDefault();
      identify.mutate({ id: loan.id, data: {
        counterpartyId: choice.counterpartyId ? Number(choice.counterpartyId) : null, name: choice.name.trim(), locality: choice.locality.trim() || null, reference: choice.reference.trim() || null, separate: choice.separate,
        ...(loan.loanType === "loan_out" ? { site: site.trim() || null } : {}), expectedUpdatedAt: version, reason: reason.trim(),
      } }, {
        onSuccess: () => { onClose(); refresh(); toast({ title: say("Saved") }); },
        onError: (error) => toast({ title: say("Could not save the party"), description: errMsg(error), variant: "destructive" }),
      });
    }}>
      {loan.status === "approved" && <p className="text-sm text-destructive sm:col-span-2" data-testid="text-approval-reset">{say("Changing the party or site withdraws the approval. The loan must be approved again.")}</p>}
      <PartyField value={choice} onChange={setChoice} label={say("Partner institution")} />
      {loan.loanType === "loan_out" && <Field label={say("Site or venue")} help={say("Only if this borrower keeps works at more than one place.")} className="sm:col-span-2"><input className="inp" maxLength={200} data-testid="input-loan-site" value={site} onChange={(e) => setSite(e.target.value)} /></Field>}
      <Field label={say("Evidence or reason")} className="sm:col-span-2"><input className="inp" required minLength={10} data-testid="input-party-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <div className="flex gap-2 sm:col-span-2"><Button type="submit" size="sm" className="min-h-11" disabled={identify.isPending} data-testid="button-save-party">{say("Save")}</Button><Button type="button" variant="ghost" size="sm" className="min-h-11" data-testid="button-cancel-party" onClick={onClose}>{say("Cancel")}</Button></div>
    </form>
  );
}
