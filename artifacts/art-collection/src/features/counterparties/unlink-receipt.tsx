import { useState, type ReactNode } from "react";
import { useConfirmReceiptParty, useLinkReceiptToLoan, useListReceiptLoanCandidates, useUnlinkReceiptFromLoan, type EntryExitRecord } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/kit";
import { useRefresh } from "@/lib/use-refresh";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/format";
import { say } from "@/lib/i18n/phrase";

/** Why an open arrival needs a decision. It stays on the row until one is made. */
export function ReceiptDiscrepancy({ receipt }: { receipt: EntryExitRecord }) {
  if (!receipt.discrepancy) return null;
  const why = {
    purpose: say("Linked to a loan although recorded for another purpose. It stays open when that loan ends."),
    objects: say("Linked to a loan but lists other objects too. It stays open when that loan ends."),
    party: say("Linked to a loan with another party. It stays open when that loan ends."),
    unconfirmed: say("Linked to a loan, but more than one party has this name. Confirm the party or unlink it."),
    unlinked: say("This looks like the arrival of a loan but is not linked to it."),
  }[receipt.discrepancy];
  return <div role="alert" className="max-w-56 whitespace-normal text-destructive" data-testid={`text-discrepancy-${receipt.id}`}>{why}</div>;
}

type ReviewedLoan = { id: number; loanNumber: string; institutionName: string; updatedAt: string };
/** The receipt and loans as they were when the decision was opened. A refresh does not replace them. */
type Review = { action: "confirm-party" | "unlink" | "link"; receipt: EntryExitRecord; loans: ReviewedLoan[] };

/**
 * The deliberate decisions about an open arrival and a loan: confirm who it is
 * with, take it off the loan, or link it to the loan it is the arrival of.
 */
export function ReceiptLinkActions({ receipt }: { receipt: EntryExitRecord }) {
  const [review, setReview] = useState<Review | null>(null);
  const open = receipt.recordType === "entry" && ["received", "open"].includes(receipt.status);
  const start = (action: Review["action"], loans: ReviewedLoan[]) => () => setReview({ action, receipt, loans });
  const button = (action: Review["action"], label: string, loans: ReviewedLoan[]) => (
    <Button variant="outline" size="sm" className="ms-2 min-h-11 text-xs" data-testid={`button-${action}-${receipt.id}`} onClick={start(action, loans)}>{label}</Button>
  );
  const linked = receipt.linkedLoan;
  return (
    <>
      {open && linked && !receipt.counterpartyBasis && button("confirm-party", say("Confirm party"), [linked])}
      {open && linked && button("unlink", say("Unlink from loan"), [linked])}
      {open && !receipt.sourceLoanId && receipt.discrepancy === "unlinked" && <LinkButton receipt={receipt} button={(loans) => button("link", say("Link to loan"), loans)} />}
      {review && <Decision review={review} close={() => setReview(null)} />}
    </>
  );
}

function LinkButton({ receipt, button }: { receipt: EntryExitRecord; button: (loans: ReviewedLoan[]) => ReactNode }) {
  const { data: loans } = useListReceiptLoanCandidates(receipt.id);
  return loans?.length ? button(loans) : null;
}

function Decision({ review: { action, receipt, loans }, close }: { review: Review; close: () => void }) {
  const confirm = useConfirmReceiptParty();
  const unlink = useUnlinkReceiptFromLoan();
  const link = useLinkReceiptToLoan();
  const [chosen, setChosen] = useState(loans[0]!.id);
  const [reason, setReason] = useState("");
  const refresh = useRefresh();
  const { toast } = useToast();
  const values = { reference: receipt.referenceNumber };
  const text = {
    "confirm-party": { send: confirm, label: say("Confirm party"), failure: say("Could not confirm the party"),
      explanation: say("Use this only if the evidence shows that receipt {reference} is the arrival of that loan. Its recorded name is kept.", values) },
    unlink: { send: unlink, label: say("Unlink from loan"), failure: say("Could not unlink the receipt"),
      explanation: say("Use this only if receipt {reference} is not the arrival of that loan. It stays open and the works do not move.", values) },
    link: { send: link, label: say("Link to loan"), failure: say("Could not link the receipt"),
      explanation: say("Use this only if receipt {reference} is the arrival of the chosen loan. If the works have gone back, it closes on that date. Nothing moves.", values) },
  }[action];
  const loan = loans.find((one) => one.id === chosen)!;
  const named = (one: ReviewedLoan) => `${one.loanNumber} · ${one.institutionName}`;
  return (
    <Dialog open onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="bg-card">
        <DialogHeader>
          <DialogTitle>{text.label}</DialogTitle>
          <DialogDescription>{text.explanation}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          const data = { loanId: loan.id, expectedUpdatedAt: receipt.updatedAt, expectedLoanUpdatedAt: loan.updatedAt, reason: reason.trim() };
          text.send.mutate({ id: receipt.id, data }, {
            onSuccess: () => { close(); refresh(); toast({ title: say("Saved") }); },
            onError: (error) => {
              toast({ title: text.failure, description: errMsg(error), variant: "destructive" });
              // Something is not as it was reviewed: show what is true now and ask again.
              if ((error as { status?: number }).status === 409) { close(); refresh(); }
            },
          });
        }}>
          <Field label={say("Loan")}>
            {action === "link" ? (
              <select className="inp" data-testid="select-link-loan" value={String(chosen)} onChange={(e) => setChosen(Number(e.target.value))}>
                {loans.map((one) => <option key={one.id} value={one.id}>{named(one)}</option>)}
              </select>
            ) : <p className="text-sm" data-testid="text-decision-loan">{named(loan)}</p>}
          </Field>
          <Field label={say("Evidence or reason")}><input className="inp" required minLength={10} data-testid={`input-${action}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" className="min-h-11" disabled={text.send.isPending} data-testid={`button-confirm-${action}`}>{text.label}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
