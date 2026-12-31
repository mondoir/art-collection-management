import { apiJson } from "@/components/system-ops/types";
import { say } from "@/lib/i18n/phrase";
import type { AuthorityKind, AuthorityRole } from "../../../../../lib/authority-roles.mjs";

export type Authority = {
  id: number; kind: AuthorityKind; label: string; detail: string | null; otherNames: string[]; broaderId: number | null;
  externalUri: string | null; note: string | null; mergedIntoId: number | null; archived: boolean; updatedAt: string;
};
export type AuthorityDetail = Authority & { broader: Authority | null; links: number; worksTotal: number; works: { id: number; number: string; title: string; role: AuthorityRole }[] };
export type ArtworkLink = { id: number; role: AuthorityRole; record: Authority };
export type ReviewText = { text: string; works: number; suggestions: Authority[] };
export type ReviewWork = { id: number; number: string; title: string; date: string | null };

const send = <T>(path: string, method: string, body?: unknown) => apiJson<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const listAuthorities = (options: { kind?: string; search?: string; offset?: number; limit?: number; archived?: boolean }) => {
  const query = new URLSearchParams();
  if (options.kind) query.set("kind", options.kind);
  if (options.search) query.set("search", options.search);
  if (options.offset) query.set("offset", String(options.offset));
  if (options.limit) query.set("limit", String(options.limit));
  if (options.archived) query.set("archived", "1");
  return apiJson<{ total: number; items: Authority[] }>(`/authorities?${query}`);
};
export const getAuthority = (id: number, offset = 0) => apiJson<AuthorityDetail>(`/authorities/${id}${offset ? `?offset=${offset}` : ""}`);
export const createAuthority = (body: Record<string, unknown>) => send<Authority>("/authorities", "POST", body);
export const updateAuthority = (id: number, body: Record<string, unknown>) => send<Authority>(`/authorities/${id}`, "PATCH", body);
export const mergeAuthority = (from: Authority, intoId: number) => send<Authority>(`/authorities/${from.id}/merge`, "POST", { intoId, expectedUpdatedAt: from.updatedAt });
export const artworkLinks = (artworkId: number) => apiJson<ArtworkLink[]>(`/artworks/${artworkId}/authorities`);
export const addLink = (artworkId: number, authorityId: number, role: AuthorityRole) => send(`/artworks/${artworkId}/authorities`, "POST", { authorityId, role });
export const removeLink = (artworkId: number, linkId: number) => send(`/artworks/${artworkId}/authorities/${linkId}`, "DELETE");
export const reviewTexts = (offset: number) => apiJson<{ total: number; items: ReviewText[] }>(`/authority-review?offset=${offset}`);
export const reviewWorks = (text: string) => apiJson<ReviewWork[]>(`/authority-review/works?text=${encodeURIComponent(text)}`);
export const linkMakers = (text: string, authorityId: number, artworkIds: number[]) => send<{ linked: number }>("/authority-review/link", "POST", { text, authorityId, artworkIds });

export const lookupSettings = () => apiJson<{ vocabularyLookup: boolean; revision: number }>("/settings");
export const setLookup = (vocabularyLookup: boolean, revision: number) => send("/settings", "PATCH", { vocabularyLookup, revision });
export const gettyLookup = (kind: AuthorityKind, q: string) => apiJson<{ name: string; uri: string }[]>(`/authority-lookup?kind=${kind}&q=${encodeURIComponent(q)}`);

export const kindLabel = (kind: AuthorityKind) =>
  ({ person: say("Person"), organisation: say("Organisation"), place: say("Place"), term: say("Term"), series: say("Series") })[kind];
export const roleLabel = (role: AuthorityRole) =>
  ({
    maker: say("Maker"), associated: say("Associated name"), made_at: say("Place made"), depicted: say("Depicted"), subject: say("Subject"),
    material: say("Material"), technique: say("Technique"), object_type: say("Object type"), style: say("Style or period"), series: say("Series"),
  })[role];
export const nameOf = (record: Pick<Authority, "label" | "detail">) => (record.detail ? `${record.label} (${record.detail})` : record.label);
