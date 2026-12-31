import { apiJson } from "@/components/system-ops/types";
import { say } from "@/lib/i18n/phrase";
import { fmtDate } from "@/lib/format";

export type State = "cancelled" | "open" | "upcoming" | "past";
export type Venue = { id: number; name: string; city: string | null; locationId: number | null; opensOn: string | null; closesOn: string | null };
export type Exhibition = { id: number; title: string; organiser: string | null; summary: string | null; cancelled: boolean; archived: boolean; updatedAt: string; state: State; venues: Venue[] };
export type Kind = "loan" | "movement" | "condition";
export type Choice = { refId: number; label: string; date: string; status: string };
export type ObjectEntry = {
  id: number; artworkId: number; number: string; title: string; maker: string; archived: boolean; catalogueNumber: string | null; note: string | null;
  records: (Choice & { id: number; kind: Kind })[];
};

const send = <T = unknown>(path: string, method: string, body?: unknown) => apiJson<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const listExhibitions = (search: string, archived: boolean, offset: number) =>
  apiJson<{ total: number; items: Exhibition[] }>(`/exhibitions?${new URLSearchParams({ search, offset: String(offset), ...(archived ? { archived: "1" } : {}) })}`);
export const getExhibition = (id: number) => apiJson<Exhibition>(`/exhibitions/${id}`);
export const createExhibition = (body: Record<string, unknown>) => send<Exhibition>("/exhibitions", "POST", body);
export const updateExhibition = (id: number, body: Record<string, unknown>) => send<Exhibition>(`/exhibitions/${id}`, "PATCH", body);
export const saveVenue = (id: number, venueId: number | undefined, body: Record<string, unknown>) =>
  send(`/exhibitions/${id}/venues${venueId ? `/${venueId}` : ""}`, venueId ? "PUT" : "POST", body);
export const removeVenue = (id: number, venueId: number) => send(`/exhibitions/${id}/venues/${venueId}`, "DELETE");
export const listObjects = (id: number, offset: number) => apiJson<{ total: number; items: ObjectEntry[] }>(`/exhibitions/${id}/objects?offset=${offset}`);
export const addObject = (id: number, body: { artworkId: number; catalogueNumber: string; note: string }) => send(`/exhibitions/${id}/objects`, "POST", body);
export const removeObject = (id: number, entryId: number) => send(`/exhibitions/${id}/objects/${entryId}`, "DELETE");
export const recordChoices = (id: number, entryId: number) => apiJson<Record<Kind, Choice[]>>(`/exhibitions/${id}/objects/${entryId}/choices`);
export const addRecord = (id: number, entryId: number, kind: Kind, refId: number) => send(`/exhibitions/${id}/objects/${entryId}/records`, "POST", { kind, refId });
export const removeRecord = (id: number, entryId: number, recordId: number) => send(`/exhibitions/${id}/objects/${entryId}/records/${recordId}`, "DELETE");
export const artworkExhibitions = (artworkId: number) => apiJson<(Exhibition & { catalogueNumber: string | null })[]>(`/artworks/${artworkId}/exhibitions`);

export const stateLabel = (state: State) =>
  ({ cancelled: say("Cancelled"), open: say("On view"), upcoming: say("Upcoming"), past: say("Past") })[state];
export const kindLabel = (kind: Kind) => ({ loan: say("Loan"), movement: say("Movement"), condition: say("Condition check") })[kind];
export const period = (venue: Pick<Venue, "opensOn" | "closesOn">) =>
  venue.opensOn || venue.closesOn ? `${venue.opensOn ? fmtDate(venue.opensOn) : "?"} – ${venue.closesOn ? fmtDate(venue.closesOn) : "?"}` : say("Dates not set");
export const venueLine = (venue: Venue) => [venue.name, venue.city, period(venue)].filter(Boolean).join(" · ");
