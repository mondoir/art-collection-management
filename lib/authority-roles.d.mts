export type AuthorityKind = "person" | "organisation" | "place" | "term" | "series";
export type AuthorityRole = "maker" | "associated" | "made_at" | "depicted" | "subject" | "material" | "technique" | "object_type" | "style" | "series";
export const AUTHORITY_KINDS: readonly AuthorityKind[];
export const AUTHORITY_ROLES: Readonly<Record<AuthorityRole, readonly AuthorityKind[]>>;
export function rolesFor(kind: AuthorityKind): AuthorityRole[];
export function nameKey(name: unknown): string;
