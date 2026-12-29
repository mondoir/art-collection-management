import { useListCounterparties } from "@workspace/api-client-react";
import { Field } from "@/components/kit";
import { say } from "@/lib/i18n/phrase";
import { namesakes, noParty, partyLabel, type PartyChoice } from "./party";

/** Choose a party on file, or record one. A shared name is pointed out, never assumed. */
export function PartyField({ value, onChange, label, placeholder }: { value: PartyChoice; onChange: (next: PartyChoice) => void; label: string; placeholder?: string }) {
  const { data: parties } = useListCounterparties();
  const same = value.counterpartyId ? [] : namesakes(parties, value.name);
  const open = (parties ?? []).filter((p) => !p.archived);
  return (
    <>
      <Field label={say("Party on file")} className="sm:col-span-full" help={say("Choose the lender or borrower if it is already recorded.")}>
        <select className="inp" data-testid="select-party" value={value.counterpartyId} onChange={(e) => {
          const chosen = open.find((p) => String(p.id) === e.target.value);
          onChange(chosen ? { ...noParty(chosen.name), counterpartyId: String(chosen.id) } : noParty());
        }}>
          <option value="">{say("New party")}</option>
          {open.map((p) => <option key={p.id} value={p.id}>{partyLabel(p)}</option>)}
        </select>
      </Field>
      <Field label={label} className="sm:col-span-full">
        <input className="inp" required minLength={2} data-testid="input-party-name" readOnly={!!value.counterpartyId} placeholder={placeholder} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value, separate: false })} />
      </Field>
      {!value.counterpartyId && <>
        {same.length > 0 && (
          <div role="status" className="rounded border border-border bg-muted/30 p-3 text-sm sm:col-span-full">
            <p>{say("A party with this name is already on file. Choose it above, or record a different one with a locality or reference.")}</p>
            <ul className="mt-1 list-disc ps-5">{same.map((p) => <li key={p.id}>{partyLabel(p)}</li>)}</ul>
            <label className="mt-2 flex min-h-11 items-center gap-2">
              <input type="checkbox" data-testid="checkbox-separate-party" checked={value.separate} onChange={(e) => onChange({ ...value, separate: e.target.checked })} />
              {say("This is a different party")}
            </label>
          </div>
        )}
        <Field label={say("Locality")}><input className="inp" data-testid="input-party-locality" maxLength={200} value={value.locality} onChange={(e) => onChange({ ...value, locality: e.target.value })} /></Field>
        <Field label={say("Party reference")}><input className="inp" data-testid="input-party-reference" maxLength={200} value={value.reference} onChange={(e) => onChange({ ...value, reference: e.target.value })} /></Field>
      </>}
    </>
  );
}
