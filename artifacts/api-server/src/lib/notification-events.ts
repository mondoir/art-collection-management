// What there is to tell. Read from records, so nothing is missed when the
// server was down or email was failing at the time.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import type { RolePermissions } from "../../../../lib/role-permissions.mjs";

export const KINDS = ["security", "backup", "expiry"] as const;
export type Kind = (typeof KINDS)[number];
export interface Notice {
  key: string;
  line: string;
}

/** Who may opt in to each kind. Checked again when sending. */
export const NEEDS: Record<Kind, keyof RolePermissions> = {
  security: "canManageUsers",
  backup: "canManageSettings",
  expiry: "canViewValuations",
};

const SECURITY_ACTIONS = [
  "LOGIN_LOCKED", "CREATE_USER", "UPDATE_USER", "DELETE_USER", "ADMIN_RESET_PASSWORD", "OFFLINE_ADMIN_RESET",
  "PASSWORD_RESET_BY_EMAIL", "NETWORK_POLICY_CHANGED", "OFFLINE_NETWORK_RESET", "SESSION_POLICY_CHANGED",
];
const DAYS_AHEAD = 30;

async function rows(query: ReturnType<typeof sql>): Promise<Notice[]> {
  return (await db.execute(query)).rows as unknown as Notice[];
}

const SOURCES: Record<Kind, () => Promise<Notice[]>> = {
  security: () =>
    rows(sql`select 'audit:' || event_key as key, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"') || '  ' || summary as line
      from audit_logs where created_at > now() - interval '48 hours'
      and action in (${sql.join(SECURITY_ACTIONS.map((a) => sql`${a}`), sql`, `)}) order by created_at limit 100`),
  backup: () =>
    rows(sql`select 'backup-offsite:' || id as key, 'The off-site copy of backup ' || filename || ' has not succeeded.' as line
        from backup_snapshots where replication_issue is not null and created_at > now() - interval '14 days'
      union all
      select 'backup-overdue:' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD'), 'No successful scheduled backup in the last 48 hours.'
        from backup_settings s where s.auto_backup_enabled
        and not exists (select 1 from backup_snapshots b where b.trigger_type = 'scheduled' and b.created_at > now() - interval '48 hours')
        and exists (select 1 from audit_logs where created_at < now() - interval '48 hours')
      limit 100`),
  // Date columns are text here. Only well-formed values are compared.
  expiry: () => {
    const due = (column: string) =>
      sql.raw(`${column} ~ '^\\d{4}-\\d{2}-\\d{2}$' and ${column} >= to_char(current_date, 'YYYY-MM-DD') and ${column} <= to_char(current_date + ${DAYS_AHEAD}, 'YYYY-MM-DD')`);
    return rows(sql`select 'insurance:' || id || ':' || end_date as key, 'Insurance policy ' || policy_number || ' ends on ' || end_date || '.' as line
        from insurance_policies where status = 'active' and ${due("end_date")}
      union all
      select 'loan:' || id || ':' || end_date, 'Loan ' || loan_number || ' ends on ' || end_date || '.'
        from loans where status not in ('requested', 'rejected', 'cancelled', 'returned', 'closed') and ${due("end_date")}
      union all
      select 'valuation:' || id || ':' || renewal_due_date, 'A valuation is due for renewal on ' || renewal_due_date || ' (record ' || id || ').'
        from valuations where ${due("renewal_due_date")}
      limit 100`);
  },
};

export const eventsFor = (kind: Kind) => SOURCES[kind]();
