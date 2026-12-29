import type { RolePermissions } from "../../../../lib/role-permissions.mjs";

/** Who may open which page. The server enforces each request; this keeps the menu and the address bar in step with it. */
const PAGES: Record<string, (permissions: Partial<RolePermissions>, role: string) => boolean> = {
  "/valuations": (p) => Boolean(p.canViewValuations),
  "/audit": (p) => Boolean(p.canViewAuditLogs),
  "/publishing": (_p, role) => role === "registrar" || role === "super_admin",
  "/users": (p) => Boolean(p.canManageUsers),
  "/migrations": (p, role) => Boolean(p.canManageSettings) || role === "registrar",
  "/settings": (p) => Boolean(p.canManageSettings),
  "/email": (p) => Boolean(p.canManageSettings),
  "/system": (p) => Boolean(p.canManageSettings),
};
/** These pages give their own explanation to someone without access. */
const SELF_EXPLAINING = new Set(["/settings", "/system"]);

type Operator = { permissions?: Partial<RolePermissions>; user: { role: string } } | null | undefined;

export function canOpen(path: string, operator: Operator): boolean {
  const rule = PAGES[`/${path.split(/[/?]/)[1] ?? ""}`];
  return !rule || Boolean(operator && rule(operator.permissions ?? {}, operator.user.role));
}
export function isRefused(path: string, operator: Operator): boolean {
  return Boolean(operator) && !SELF_EXPLAINING.has(`/${path.split(/[/?]/)[1] ?? ""}`) && !canOpen(path, operator);
}
