// The only definition of what each role may do. The server enforces it and Help
// shows it, so the two cannot disagree.
const allow = (...granted) =>
  Object.freeze(
    Object.fromEntries(PERMISSIONS.map((key) => [key, granted.includes(key)])),
  );

export const PERMISSIONS = Object.freeze([
  "canMutateCatalogue",
  "canLogCondition",
  "canManageLoans",
  "canViewValuations",
  "canViewAuditLogs",
  "canManageUsers",
  "canManageSettings",
  "canManageApiKeys",
]);
export const ROLE_PERMISSIONS = Object.freeze({
  super_admin: allow(...PERMISSIONS),
  registrar: allow(
    "canMutateCatalogue",
    "canLogCondition",
    "canManageLoans",
    "canViewValuations",
    "canViewAuditLogs",
  ),
  curator: allow("canMutateCatalogue"),
  conservator: allow("canLogCondition"),
  viewer: allow(),
});
