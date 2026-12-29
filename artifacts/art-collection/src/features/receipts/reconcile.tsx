import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  createAcquisition,
  returnDeposit,
  updateEntryExit,
  useGetReceiptEvidence,
  type EntryExitRecord,
  type ReceiptWork,
} from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errMsg, today } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

export function Reconcile({
  receipt,
  onClose,
}: {
  receipt: EntryExitRecord;
  onClose: () => void;
}) {
  const { operator } = useAppRuntime();
  const canWrite = operator?.permissions.canMutateCatalogue;
  const canRelease =
    canWrite &&
    ["registrar", "super_admin"].includes(operator?.user.role ?? "");
  const client = useQueryClient();
  const query = useGetReceiptEvidence(receipt.id, {
    query: { retry: false, gcTime: 0 },
  });
  const { data } = query;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, select] = useState<ReceiptWork>();
  async function run(
    action: () => Promise<unknown>,
    success: string,
    close = false,
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      select(undefined);
      setNotice(success);
      await client.invalidateQueries();
      if (close) onClose();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[85dvh] overflow-auto">
        <DialogHeader>
          <DialogTitle>{say("Verify receipt {referenceNumber}", { referenceNumber: receipt.referenceNumber })}</DialogTitle>
          <DialogDescription>{say("Check each object against its custody procedure before closing the receipt.")}</DialogDescription>
        </DialogHeader>
        {query.isLoading ? (
          <p role="status">{say("Checking evidence...")}</p>
        ) : query.isError || !data ? (
          <div role="alert">{say("Could not load evidence.")}{" "}
            <Button onClick={() => query.refetch()}>{say("Retry")}</Button>
          </div>
        ) : (
          <>
            <p className="text-sm" role="status">
              {data.message}
            </p>
            {data.items.map((work) => (
              <section className="space-y-2 border-t pt-3" key={work.id}>
                <h3 className="font-medium">{work.title}</h3>
                <p className="text-sm">{work.description}</p>
                {work.canReturn && canRelease && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      className="min-h-11"
                      variant="outline"
                      disabled={busy}
                      onClick={() => select(work)}
                    >{say("Return to owner")}</Button>
                    <Button
                      className="min-h-11"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        run(
                          () =>
                            createAcquisition({
                              objectSummary: work.title,
                              artworkId: work.id,
                              entryExitId: receipt.id,
                              acquisitionMethod: "purchase",
                            }),
                          say("Purchase proposal created. Complete approval, title evidence and accession in Governance."),
                        )
                      }
                    >{say("Propose purchase")}</Button>
                  </div>
                )}
                {selected?.id === work.id && (
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const fields = new FormData(e.currentTarget);
                      const value = (key: string) =>
                        String(fields.get(key) ?? "").trim();
                      void run(
                        () =>
                          returnDeposit(receipt.id, {
                            receiptKey: data.receiptKey,
                            registerId: work.registerId,
                            date: value("date"),
                            recipient: value("recipient"),
                            reference: value("reference"),
                          }),
                        say("Return recorded. Physical custody has ended."),
                      );
                    }}
                  >
                    <label className="block text-sm">{say("Recipient")}<Input
                        name="recipient"
                        required
                        minLength={2}
                        maxLength={200}
                      />
                    </label>
                    <label className="block text-sm">{say("Handover date")}<Input
                        name="date"
                        type="date"
                        min={receipt.recordedDate}
                        max={today()}
                        required
                      />
                    </label>
                    <label className="block text-sm">{say("Signed handover reference")}<Input
                        required
                        name="reference"
                        minLength={2}
                        maxLength={300}
                      />
                    </label>
                    <p className="text-sm">{say("Confirmation clears this object’s location, removes it from publication and issues a sealed exit receipt.")}</p>
                    <Button className="min-h-11" disabled={busy}>{say("Confirm physical handover")}</Button>
                  </form>
                )}
              </section>
            ))}
            {data.outcome && canWrite && (
              <Button
                className="min-h-11"
                disabled={busy}
                onClick={() =>
                  run(
                    () =>
                      updateEntryExit(receipt.id, {
                        status: data.outcome,
                        returnDate: data.date,
                      }),
                    say("Receipt sealed."),
                    true,
                  )
                }
              >{say("Seal as {outcome} ({date})", { outcome: data.outcome, date: data.date })}</Button>
            )}
          </>
        )}
        {busy && <p role="status">{say("Saving...")}</p>}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
