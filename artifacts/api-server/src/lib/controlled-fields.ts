import { refuse } from "./publication-policy";

// A record edit may repeat these values, as a form that sends the whole record
// does, but only the named procedure may change them.
const CONTROLLED = {
  currentLocationId: "Location changes are recorded as a movement.",
  accessionNumber: "An accession number is changed by renumbering the object.",
  status: "Status changes through movements, loans and disposal.",
  legalStatus: "Legal status changes through acquisition, loans and disposal.",
  inventoryVerified: "An object is verified by a location count.",
  lastInventoryDate: "An object is verified by a location count.",
} as const;

export function refuseControlledChanges(sent: object, stored: object): void {
  for (const [field, message] of Object.entries(CONTROLLED)) {
    const next = (sent as Record<string, unknown>)[field];
    if (next === undefined) continue;
    const before = (stored as Record<string, unknown>)[field] ?? (field === "inventoryVerified" ? false : null);
    const after = next instanceof Date ? next.toISOString().slice(0, 10) : next;
    if (after !== before) refuse(message, 409, "CONTROLLED_FIELD");
  }
}
