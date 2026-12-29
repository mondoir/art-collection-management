// What a loan edit may carry. A field that would be dropped is refused, so that
// a reply of 200 always means the change asked for was the change made.
import { UpdateLoanBody } from "@workspace/api-zod";
import { partyRefused } from "./counterparty";

const HANDLED = new Set([
  ...Object.keys(UpdateLoanBody.shape),
  "adoptReceiptIds", "agreementSignedAt", "agreementSignedByCounterparty", "agreementSignedByStaff", "amendmentReason",
  "arrivalLocationId", "artworkIds", "contactEmail", "contactName", "courierRequired", "exhibitionTitle",
  "expectedUpdatedAt", "locationId", "purpose", "returnLocationId",
]);

export function requireKnownLoanFields(raw: Record<string, unknown>, loan: { institutionName: string; counterpartyId: number | null }) {
  const same = (key: string) =>
    (key === "institutionName" && typeof raw[key] === "string" && (raw[key] as string).trim() === loan.institutionName) ||
    (key === "counterpartyId" && raw[key] === loan.counterpartyId);
  for (const key of Object.keys(raw)) {
    if (HANDLED.has(key) || same(key)) continue;
    if (key === "institutionName" || key === "counterpartyId")
      throw partyRefused(409, "COUNTERPARTY_CHANGE_UNSUPPORTED", "An ordinary edit cannot change who the loan is with. Use Identify party.");
    throw partyRefused(400, "UNKNOWN_FIELD", "The request contains a field that cannot be changed here.");
  }
}
