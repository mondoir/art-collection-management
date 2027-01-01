export const CLASSIFICATIONS: readonly string[];
export const CUSTODY_STATUSES: readonly string[];
export const LEGAL_STATUSES: readonly string[];
export function classificationTerm(raw: unknown): string;
export const LOCATION_TYPES: readonly string[];
export function locationWord(value: string): string;
export function custodyStatusAt(locationType: string): "on_display" | "in_conservation" | "in_storage";
