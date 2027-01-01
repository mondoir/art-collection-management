export const PROVENANCE_METHODS: readonly ["created", "commission", "purchase", "auction", "gift", "bequest", "inheritance", "exchange", "transfer", "unknown"];
export const PROVENANCE_CERTAINTY: readonly ["certain", "probable", "uncertain"];
export type ProvenanceMethod = (typeof PROVENANCE_METHODS)[number];
export type ProvenanceCertainty = (typeof PROVENANCE_CERTAINTY)[number];
export function isPartialDate(value: string): boolean;
export function isAfter(first: string, second: string): boolean;
type Period = { dateFrom: string | null; dateTo: string | null };
export function gapYears(earlier: Period, later: Period): { from: number; to: number } | null;
export function overlaps(earlier: Period, later: Period): boolean;
