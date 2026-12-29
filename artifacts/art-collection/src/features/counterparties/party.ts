import type { Counterparty } from "@workspace/api-client-react";

export type PartyChoice = { name: string; counterpartyId: string; locality: string; reference: string; separate: boolean };
export const noParty = (name = ""): PartyChoice => ({ name, counterpartyId: "", locality: "", reference: "", separate: false });

/** Two spellings the server would treat as one name. It only prompts; it never chooses. */
const key = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
export const namesakes = (parties: Counterparty[] | undefined, name: string) => (parties ?? []).filter((p) => !p.archived && key(p.name) === key(name));
export const partyLabel = (p: Counterparty) => [p.name, p.locality, p.reference].filter(Boolean).join(", ");

/** What a new loan or receipt sends about its party. */
export const partyFields = (choice: PartyChoice) =>
  choice.counterpartyId
    ? { counterpartyId: Number(choice.counterpartyId) }
    : { counterpartyLocality: choice.locality.trim() || null, counterpartyReference: choice.reference.trim() || null, separateCounterparty: choice.separate };
