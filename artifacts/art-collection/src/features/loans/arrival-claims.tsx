import { say } from "@/lib/i18n/phrase";
import { fmtDate } from "@/lib/format";

export interface ArrivalClaim {
  id: number;
  reference: string;
  recordedDate: string;
}

/** An arrival already on record is this loan's only when the registrar says so. */
export function ArrivalClaims({ claims, claimed, onChange }: { claims: ArrivalClaim[]; claimed: number[]; onChange: (ids: number[]) => void }) {
  if (!claims.length) return null;
  return (
    <fieldset className="mb-3 space-y-1">
      <legend className="eyebrow mb-1">{say("Arrivals already on record")}</legend>
      {claims.map((claim) => (
        <label key={claim.id} className="flex min-h-11 items-center gap-2">
          <input type="checkbox" data-testid={`checkbox-claim-${claim.id}`} checked={claimed.includes(claim.id)} onChange={(e) => onChange(e.target.checked ? [...claimed, claim.id] : claimed.filter((id) => id !== claim.id))} />
          <span>{say("Receipt {reference} of {date} is the arrival of this loan", { reference: claim.reference, date: fmtDate(claim.recordedDate) })}</span>
        </label>
      ))}
    </fieldset>
  );
}
