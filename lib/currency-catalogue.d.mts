export const legacyUnits: readonly string[];
export const catalogueVersion: string;
export const minorUnits: Readonly<Partial<Record<string, 0 | 2 | 3 | 4>>>;
export const activeCodes: readonly string[];
export const historicCodes: readonly string[];
export const unpricedCodes: readonly string[];
export function activeCurrency(value: unknown): string | null;
export function storedCurrency(value: unknown): string | null;
