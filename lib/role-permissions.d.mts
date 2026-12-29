export type RoleName =
  | "super_admin"
  | "registrar"
  | "curator"
  | "conservator"
  | "viewer";
export type Permission =
  | "canMutateCatalogue"
  | "canLogCondition"
  | "canManageLoans"
  | "canViewValuations"
  | "canViewAuditLogs"
  | "canManageUsers"
  | "canManageSettings"
  | "canManageApiKeys";
export type RolePermissions = Readonly<Record<Permission, boolean>>;
export const PERMISSIONS: readonly Permission[];
export const ROLE_PERMISSIONS: Readonly<Record<RoleName, RolePermissions>>;
