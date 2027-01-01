import { apiJson } from "@/components/system-ops/types";
import { say } from "@/lib/i18n/phrase";
import type { ProvenanceCertainty, ProvenanceMethod } from "../../../../../lib/provenance.mjs";

export type ProvenanceEntry = {
  id: number; position: number; ownerName: string; authorityId: number | null; method: ProvenanceMethod; certainty: ProvenanceCertainty;
  dateFrom: string | null; dateTo: string | null; place: string | null; source: string | null; note: string | null; isPublic: boolean; updatedAt: string;
  /** The source and note are not shown to this account. */
  restricted?: boolean;
};

const url = (artworkId: number, rest = "") => `/artworks/${artworkId}/provenance${rest}`;
export const listProvenance = (artworkId: number) => apiJson<ProvenanceEntry[]>(url(artworkId));
export const saveEntry = (artworkId: number, body: Record<string, unknown>, entry: ProvenanceEntry | null) =>
  apiJson(url(artworkId, entry ? `/${entry.id}` : ""), { method: entry ? "PATCH" : "POST", body: JSON.stringify({ ...body, expectedUpdatedAt: entry?.updatedAt }) });
export const moveEntry = (artworkId: number, id: number, direction: "earlier" | "later") =>
  apiJson(url(artworkId, `/${id}/move`), { method: "POST", body: JSON.stringify({ direction }) });
export const removeEntry = (artworkId: number, id: number) => apiJson(url(artworkId, `/${id}`), { method: "DELETE" });

export const methodLabel = (method: ProvenanceMethod) =>
  ({
    created: say("Made by"), commission: say("Commissioned"), purchase: say("Purchased"), auction: say("Bought at auction"), gift: say("Received as a gift"),
    bequest: say("Bequeathed"), inheritance: say("Inherited"), exchange: say("Exchanged"), transfer: say("Transferred"), unknown: say("Not known"),
  })[method];
export const certaintyLabel = (certainty: ProvenanceCertainty) =>
  ({ certain: say("Certain"), probable: say("Probable"), uncertain: say("Uncertain") })[certainty];
