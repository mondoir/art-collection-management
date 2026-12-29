// Who a loan or receipt is with. A record identifies a party; a name does not.
// Nothing here ever joins two records, or an old record to one, by name alone.
import { asc, eq, isNull, sql } from "drizzle-orm";
import { db, counterpartiesTable, type CounterpartyRow } from "@workspace/db";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** For noticing that two names look alike, never for deciding that they are one. */
export const partyKey = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("und");
export const partyLabel = (party: Pick<CounterpartyRow, "name" | "locality" | "reference">) =>
  [party.name, party.locality, party.reference].filter(Boolean).join(", ");

export const partyRefused = (statusCode: number, code: string, message: string, candidates?: CounterpartyRow[]) =>
  Object.assign(new Error(message), { statusCode, status: statusCode, code, candidates });

export const optionalText = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().replace(/\s+/g, " ").slice(0, 200) : null);
export function partyId(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0)
    throw partyRefused(400, "COUNTERPARTY_NOT_FOUND", "Choose a party from the list.");
  return value;
}

/** A party that can be chosen: it exists and is not archived. */
export async function chosenParty(tx: Tx, id: number): Promise<CounterpartyRow> {
  const [party] = await tx.select().from(counterpartiesTable).where(eq(counterpartiesTable.id, id)).for("share");
  if (!party) throw partyRefused(404, "COUNTERPARTY_NOT_FOUND", "Choose a party from the list.");
  if (party.deletedAt) throw partyRefused(409, "COUNTERPARTY_ARCHIVED", "This party is archived. Restore it before using it again.");
  return party;
}

/**
 * Held by every change to the directory, from its duplicate check to its commit:
 * a create, rename or return from the archive sees what the one before it wrote.
 */
export const lockDirectory = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('mondoir-counterparty'))`);

export const stale = () => partyRefused(409, "STALE_RECORD", "This record was changed by someone else. Close it, review the current record and edit again.");

/** A change made from an older copy would undo someone else's. */
export function requireVersion(sent: unknown, current: Date) {
  if (sent === undefined) throw partyRefused(428, "REVISION_REQUIRED", "Send the version of the record you are editing.");
  if (sent !== current.toISOString()) throw stale();
}

export interface NewParty {
  name: string;
  locality?: unknown;
  reference?: unknown;
  /** The caller has seen the parties of this name and means another one. */
  separate?: unknown;
}

/** A new party. With a namesake on file, only an explicit, distinguishable one. */
export async function createParty(tx: Tx, input: NewParty): Promise<CounterpartyRow> {
  const name = input.name.normalize("NFC").trim();
  const key = partyKey(name);
  if (key.length < 2 || name.length > 200) throw partyRefused(400, "VALIDATION_ERROR", "Enter the name of the party.");
  await lockDirectory(tx);
  const namesakes = (await tx.select().from(counterpartiesTable).where(isNull(counterpartiesTable.deletedAt)).orderBy(asc(counterpartiesTable.id)))
    .filter((party) => partyKey(party.name) === key);
  const locality = optionalText(input.locality);
  const reference = optionalText(input.reference);
  if (namesakes.length) {
    if (input.separate !== true)
      throw partyRefused(409, "COUNTERPARTY_CHOICE_REQUIRED", "A party with this name is already on file. Choose it, or record a separate one.", namesakes);
    const detail = (l: string | null, r: string | null) => `${partyKey(l ?? "")}\n${partyKey(r ?? "")}`;
    if ((!locality && !reference) || namesakes.some((other) => detail(other.locality, other.reference) === detail(locality, reference)))
      throw partyRefused(400, "COUNTERPARTY_DETAIL_REQUIRED", "Give a locality or reference that tells this party apart from the others of the same name.", namesakes);
  }
  const [made] = await tx.insert(counterpartiesTable).values({ name, locality, reference }).returning();
  return made!;
}

/** The party a new record is with: the one chosen, or a new one. */
export async function resolveParty(tx: Tx, input: NewParty & { id?: unknown }): Promise<CounterpartyRow> {
  const id = partyId(input.id);
  if (id === null) return createParty(tx, input);
  const party = await chosenParty(tx, id);
  if (partyKey(input.name) !== partyKey(party.name))
    throw partyRefused(409, "COUNTERPARTY_NAME_MISMATCH", "The name does not belong to the chosen party.");
  return party;
}

export type ReceiptSide = { partyId: number | null; basis: string | null; party: string };
export type LoanSide = { counterpartyId: number | null; institutionName: string };
export type Directory = { id: number; name: string }[];

/** Every party, archived ones included: a receipt may be older than the archiving. */
export const directory = (tx: Pick<typeof db, "select">): Promise<Directory> =>
  tx.select({ id: counterpartiesTable.id, name: counterpartiesTable.name }).from(counterpartiesTable);

/**
 * The one rule for whether a receipt is with the party of a loan.
 * An identity a person recorded or confirmed stands through every rename, and
 * only the same identity matches it. An identity of unknown origin counts only
 * if the recorded name agrees. A name alone proves nothing when more than one
 * party has it ('unconfirmed'): then a person has to say.
 */
export function partyEvidence(parties: Directory, receipt: ReceiptSide, loan: LoanSide): "proven" | "different" | "unconfirmed" {
  const identified = receipt.partyId !== null && loan.counterpartyId !== null;
  if (identified && receipt.partyId !== loan.counterpartyId) return "different";
  if (identified && receipt.basis) return "proven";
  const written = partyKey(receipt.party);
  const current = identified ? parties.find((party) => party.id === receipt.partyId)?.name : undefined;
  if (written !== partyKey(loan.institutionName) && (current === undefined || partyKey(current) !== written)) return "different";
  if (identified) return "proven";
  return parties.filter((party) => partyKey(party.name) === written).length > 1 ? "unconfirmed" : "proven";
}
