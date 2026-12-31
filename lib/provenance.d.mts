export const PROVENANCE_METHODS: readonly ["created", "commission", "purchase", "auction", "gift", "bequest", "inheritance", "exchange", "transfer", "unknown"];
export const PROVENANCE_CERTAINTY: readonly ["certain", "probable", "uncertain"];
export type ProvenanceMethod = (typeof PROVENANCE_METHODS)[number];
export type ProvenanceCertainty = (typeof PROVENANCE_CERTAINTY)[number];
export function isPartialDate(value: string): boolean;
export function isAfter(first: string, second: string): boolean;
export function hasGap(earlier: { dateFrom: string | null; dateTo: string | null }, later: { dateFrom: string | null; dateTo: string | null }): boolean;
