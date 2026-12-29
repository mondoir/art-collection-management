import type {orgUsersTable} from "@workspace/db";

export function formatUser(u: typeof orgUsersTable.$inferSelect) {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    department: u.department,
    status: u.status,
    mustChangePassword: u.mustChangePassword,
    securityRevision: u.securityRevision,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
  };
}
