import { useState } from "react";
import { Link } from "wouter";
import { useListCounterparties, useUpdateCounterparty, type LoanRecord } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/kit";
import { useRefresh } from "@/lib/use-refresh";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/format";
import { say } from "@/lib/i18n/phrase";
import { LoanTerms } from "./loan-terms";
import { partyLabel } from "./party";

/** Who the loan is with: say which record, or correct the details of the one recorded. */
export function LoanParty({ loan, canManage }: { loan: LoanRecord; canManage: boolean }) {
  const { data: parties } = useListCounterparties();
  const party = parties?.find((p) => p.id === loan.counterpartyId);
  const [mode, setMode] = useState<"" | "terms" | "details">("");
  const beforeDispatch = loan.status === "requested" || loan.status === "approved";
  const [details, setDetails] = useState<{ name: string; locality: string; reference: string; version?: string }>({ name: "", locality: "", reference: "" });
  const update = useUpdateCounterparty();
  const refresh = useRefresh();
  const { toast } = useToast();
  const done = {
    onSuccess: () => { setMode(""); refresh(); toast({ title: say("Saved") }); },
    onError: (e: unknown) => toast({ title: say("Could not save the party"), description: errMsg(e), variant: "destructive" as const }),
  };
  return (
    <div className="rounded border border-border p-3.5" data-testid="panel-loan-party">
      <div className="eyebrow">{say("Party record")}</div>
      {loan.counterpartyId ? <p className="mt-1">{party ? partyLabel(party) : loan.institutionName}{loan.counterpartySite ? ` (${loan.counterpartySite})` : ""}</p>
        : <p className="mt-1 text-muted-foreground">{say("Not identified. The recorded name does not say which party was meant.")}</p>}
      {loan.unassignedLocation && <p className="mt-2 text-sm text-destructive" data-testid="text-unassigned-location">{say("Recorded at {location}, from before this party was identified. The site is not confirmed.", { location: loan.unassignedLocation })}</p>}
      {!!loan.receiptsToReview?.length && (
        <div role="alert" className="mt-2 text-sm text-destructive" data-testid="text-receipts-to-review">
          {say("Receipts that need a decision:")}{" "}
          {loan.receiptsToReview.map((reference) => <Link key={reference} href={`/entry-exit?receipt=${encodeURIComponent(reference)}`} className="me-2 inline-flex min-h-11 items-center underline" dir="ltr">{reference}</Link>)}
        </div>
      )}
      {canManage && !mode && (
        <div className="mt-2 flex flex-wrap gap-2">
          {!loan.counterpartyId ? (
            <Button variant="outline" size="sm" className="min-h-11" data-testid="button-identify-party" onClick={() => setMode("terms")}>{say("Identify party")}</Button>
          ) : <>
            {beforeDispatch && <Button variant="outline" size="sm" className="min-h-11" data-testid="button-loan-terms" onClick={() => setMode("terms")}>{say("Change this loan's party or site")}</Button>}
            <Button variant="outline" size="sm" className="min-h-11" data-testid="button-party-details" onClick={() => { if (party) setDetails({ name: party.name, locality: party.locality ?? "", reference: party.reference ?? "", version: party.updatedAt }); setMode("details"); }}>{say("Correct party details")}</Button>
          </>}
        </div>
      )}
      {canManage && loan.counterpartyId && !beforeDispatch && !mode && <p className="mt-1 text-xs text-muted-foreground" data-testid="text-terms-locked">{say("The party and site of a dispatched or closed loan cannot change. Return the works and record a new loan.")}</p>}
      {mode === "terms" && <LoanTerms loan={loan} partyName={party?.name ?? loan.institutionName} onClose={() => setMode("")} />}
      {mode === "details" && (
        <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
          e.preventDefault();
          update.mutate({ id: loan.counterpartyId!, data: { name: details.name.trim(), locality: details.locality.trim() || null, reference: details.reference.trim() || null, expectedUpdatedAt: details.version } }, done);
        }}>
          <p className="text-xs text-muted-foreground sm:col-span-2">{say("Loans and receipts keep the name they were recorded with.")}</p>
          <Field label={say("Partner institution")} className="sm:col-span-2"><input className="inp" required minLength={2} data-testid="input-party-rename" value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} /></Field>
          <Field label={say("Locality")}><input className="inp" value={details.locality} onChange={(e) => setDetails({ ...details, locality: e.target.value })} /></Field>
          <Field label={say("Party reference")}><input className="inp" value={details.reference} onChange={(e) => setDetails({ ...details, reference: e.target.value })} /></Field>
          <div className="flex gap-2 sm:col-span-2"><Button type="submit" size="sm" className="min-h-11" disabled={update.isPending} data-testid="button-save-party-details">{say("Save")}</Button><Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => setMode("")}>{say("Cancel")}</Button></div>
        </form>
      )}
    </div>
  );
}
