// The optional lookup in the Getty vocabularies. Only the typed name is sent.
import type { AuthorityKind } from "../../../../lib/authority-roles.mjs";
import { outbound } from "./pinned-https";

const ENDPOINT = "https://services.getty.edu/vocab/reconcile/";
// A collection's own series have no Getty vocabulary.
export type GettyKind = Exclude<AuthorityKind, "series">;
const VOCABULARY: Record<GettyKind, string> = { person: "ulan", organisation: "ulan", place: "tgn", term: "aat" };
export type GettyMatch = { name: string; uri: string };

export const gettyAddress = (kind: GettyKind, query: string) =>
  `${ENDPOINT}?queries=${encodeURIComponent(JSON.stringify({ q0: { query, type: `/${VOCABULARY[kind]}`, limit: 8 } }))}`;

/** Only well formed entries of the asked vocabulary are passed on. */
export function gettyMatches(kind: GettyKind, answer: unknown): GettyMatch[] {
  const result = (answer as { q0?: { result?: unknown } } | null)?.q0?.result;
  if (!Array.isArray(result)) throw new Error("getty answer not understood");
  const id = new RegExp(`^${VOCABULARY[kind]}/\\d{1,12}$`);
  return result.flatMap((entry: { id?: unknown; name?: unknown }) =>
    typeof entry?.id === "string" && id.test(entry.id) && typeof entry.name === "string"
      ? [{ name: entry.name.slice(0, 200), uri: `http://vocab.getty.edu/${entry.id}` }]
      : []).slice(0, 8);
}

export async function gettySearch(kind: GettyKind, query: string) {
  const response = await outbound.vocabulary(gettyAddress(kind, query), { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`getty status ${response.status}`);
  return gettyMatches(kind, await response.json());
}
