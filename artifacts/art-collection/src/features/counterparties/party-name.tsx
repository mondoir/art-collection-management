import { useListCounterparties, type LoanRecord } from "@workspace/api-client-react";

/** The recorded name, with what tells the party apart from others of that name. */
export function PartyName({ loan }: { loan: LoanRecord }) {
  const { data: parties } = useListCounterparties();
  const party = parties?.find((p) => p.id === loan.counterpartyId);
  const detail = [party?.locality, party?.reference, loan.counterpartySite].filter(Boolean).join(", ");
  return <>{loan.institutionName}{detail && <div className="text-xs text-muted-foreground">{detail}</div>}</>;
}
