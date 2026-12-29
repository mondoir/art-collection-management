import { and, eq, sql } from "drizzle-orm";
import { db, orgUsersTable, notificationPreferencesTable, notificationDeliveriesTable as deliveries, withCollection } from "@workspace/db";
import { getPermissionsForRole } from "./auth";
import { resolveMail } from "./integration-store";
import { sendMail, describeMailError } from "./mail";
import { eventsFor, KINDS, NEEDS, type Kind, type Notice } from "./notification-events";
import { logger } from "./logger";

const MAX_ATTEMPTS = 3;
const SUBJECTS: Record<Kind, string> = { security: "account and access changes", backup: "backup problem", expiry: "dates coming up" };

export const allowedKinds = (role: string) => KINDS.filter((kind) => getPermissionsForRole(role)[NEEDS[kind]]);

/** Take the right to send one event to one person. Safe across API processes. */
async function claim(userId: number, kind: Kind, event: Notice): Promise<number | null> {
  const result = await db.execute(sql`insert into notification_deliveries (user_id, kind, event_key, status)
    values (${userId}, ${kind}, ${event.key}, 'sending')
    on conflict (user_id, event_key) do update set status = 'sending', attempts = notification_deliveries.attempts + 1, updated_at = now()
    where notification_deliveries.attempts < ${MAX_ATTEMPTS} and (
      (notification_deliveries.status = 'failed' and notification_deliveries.updated_at < now() - interval '15 minutes')
      or (notification_deliveries.status = 'sending' and notification_deliveries.updated_at < now() - interval '1 hour'))
    returning id`);
  return (result.rows[0]?.["id"] as number | undefined) ?? null;
}

/** One digest per person and kind, at most hourly. Returns the number of messages accepted. */
export async function deliverNotifications(): Promise<number> {
  // One configuration for the whole pass.
  const { config } = await resolveMail();
  if (!config) return 0;
  return withCollection(async () => {
    const people = await db
      .select({ user: orgUsersTable, kinds: notificationPreferencesTable.kinds })
      .from(notificationPreferencesTable)
      .innerJoin(orgUsersTable, eq(orgUsersTable.id, notificationPreferencesTable.userId))
      .where(eq(orgUsersTable.status, "active"));
    let sent = 0;
    for (const kind of KINDS) {
      const wanting = people.filter(({ user, kinds }) => kinds.split(",").includes(kind) && allowedKinds(user.role).includes(kind));
      if (!wanting.length) continue;
      const events = await eventsFor(kind);
      for (const { user } of wanting) {
        const [recent] = await db
          .select({ id: deliveries.id })
          .from(deliveries)
          .where(and(eq(deliveries.userId, user.id), eq(deliveries.kind, kind), eq(deliveries.status, "sent"), sql`${deliveries.updatedAt} > now() - interval '1 hour'`))
          .limit(1);
        if (recent) continue;
        const claimed: { id: number; line: string }[] = [];
        for (const event of events) {
          const id = await claim(user.id, kind, event);
          if (id !== null) claimed.push({ id, line: event.line });
        }
        if (!claimed.length) continue;
        let issue: string | null = null;
        try {
          await sendMail({
            to: user.email,
            subject: `Mondoir Collection Manager: ${SUBJECTS[kind]}`,
            text: [...claimed.map((c) => c.line), "", `Open ${config.publicUrl} to review. You chose these alerts under My sessions.`].join("\n"),
          }, config);
          sent++;
        } catch (err) {
          issue = describeMailError(err);
          logger.error({ issue, kind }, "A notification email was not delivered");
        }
        for (const { id } of claimed) {
          await db.update(deliveries).set({ status: issue ? "failed" : "sent", issue, updatedAt: new Date() }).where(eq(deliveries.id, id));
        }
      }
    }
    return sent;
  });
}

export function startNotificationScheduler() {
  // Always running: each pass reads the settings in force, so enabling email needs no restart.
  const every = Math.max(1_000, Number(process.env["MONDOIR_CM_NOTIFY_INTERVAL_MS"]) || 10 * 60_000);
  let running = false;
  setInterval(() => {
    if (running) return;
    running = true;
    void deliverNotifications()
      .catch((err) => logger.warn({ err }, "Notification pass did not finish"))
      .finally(() => (running = false));
  }, every).unref();
}
