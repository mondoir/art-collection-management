import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import {
  useGetDisposalCustody,
  verifyHandover,
  type DisposalCustody,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errMsg, fmtDate, today } from "@/lib/format";

type Props = {
  id: number;
  canVerify: boolean;
  location?: string | null;
  onChange: () => Promise<void>;
};
export function CustodyPanel(props: Props) {
  const query = useGetDisposalCustody(props.id, {
    query: { retry: false, gcTime: 0 },
  });
  if (query.isError)
    return (
      <p role="alert">{say("Could not check physical custody.")}{" "}
        <Button variant="outline" onClick={() => void query.refetch()}>{say("Retry")}</Button>
      </p>
    );
  if (!query.data) return <p role="status">{say("Checking physical custody…")}</p>;
  return (
    <section
      aria-label={say("Physical custody")}
      className="mt-4 space-y-3 rounded-lg border border-border p-4 text-sm"
      aria-live="polite"
    >
      <h2 className="font-semibold">{say("Physical custody")}</h2>
      <CustodyState
        {...props}
        record={query.data}
        onChange={async () => {
          await Promise.all([query.refetch(), props.onChange()]);
        }}
      />
    </section>
  );
}
function CustodyState({
  id,
  location,
  record,
  canVerify,
  onChange,
}: Props & { record: DisposalCustody }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const destruction = record.method === "destruction";
  const event = destruction ? say("Destruction") : say("Handover");
  if (record.state === "conflict")
    return (
      <p>{say("Catalogue and register disagree. Ask the administrator to reconcile this work before disposal.")}</p>
    );
  if (record.state === "unverified")
    return (
      <p>{say("Custody unverified. Check the original disposal documents with the registrar.")}</p>
    );
  if (record.state === "completed")
    return (
      <p>
        {say("{event} verified on", { event: event })}{" "}{fmtDate(record.completedOn)}{say(". No longer in physical inventory.")}</p>
    );
  return (
    <>
      <p>
        {say("{event} pending. Approval recorded on", { event: event })}{" "}{fmtDate(record.approvalDate)}{say(". The work remains in inventory at")}{" "}{location || say("an unassigned location")}.
      </p>
      {canVerify && (
        <details>
          <summary className="cursor-pointer py-3 focus-visible:ring-2">{say("Record verified")}{" "}{event.toLowerCase()}
          </summary>
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!record.registerId || saving) return;
              const form = new FormData(e.currentTarget);
              setSaving(true);
              setError("");
              try {
                await verifyHandover(id, {
                  registerId: record.registerId,
                  date: String(form.get("date")),
                  verifiedBy: String(form.get("verifiedBy")),
                  reference: String(form.get("reference")),
                });
                await onChange();
              } catch (err) {
                setError(errMsg(err));
              } finally {
                setSaving(false);
              }
            }}
          >
            <label className="block">
              {say("{event} date", { event: event })}<Input
                className="min-h-11"
                name="date"
                required
                type="date"
                min={record.approvalDate}
                max={today()}
              />
            </label>
            <label className="block">
              {destruction
                ? say("Destruction witness")
                : say("Receiving party or signatory")}
              <Input
                className="min-h-11"
                name="verifiedBy"
                required
                minLength={2}
                maxLength={200}
              />
            </label>
            <label className="block">
              {destruction ? say("Destruction certificate") : say("Signed receipt")}{" "}
              reference
              <Input
                className="min-h-11"
                name="reference"
                required
                minLength={2}
                maxLength={300}
              />
            </label>
            <label className="flex items-center gap-2 min-h-11">
              <input type="checkbox" required />{say("I verified the evidence. Clear this location and remove the work from physical inventory.")}</label>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <Button className="min-h-11" type="submit" disabled={saving}>
              {saving ? say("Saving…") : say("Confirm {value}", { value: event.toLowerCase() })}
            </Button>
          </form>
        </details>
      )}
    </>
  );
}
