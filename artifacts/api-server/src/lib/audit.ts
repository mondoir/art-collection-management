import type { Request } from "express";
import { db, auditLogsTable, type OrgUserRow } from "@workspace/db";

type DbExecutor = Pick<typeof db, "insert">;

export async function recordAuditEvent(params: {
  req?: Request;
  tx?: DbExecutor;
  procedure: string;
  action: string;
  entityType: string;
  entityId?: number | null;
  summary: string;
  actorName?: string;
  /** Who acted, when the request does not carry them yet, as during sign-in. */
  actor?: OrgUserRow;
  details?: Record<string, unknown> | null;
}): Promise<void> {
  const op = params.actor ?? params.req?.operator?.user;
  // Use Express req.ip (honoring configured trust proxy) rather than raw spoofable X-Forwarded-For
  const ip = params.req?.ip || params.req?.socket?.remoteAddress || "127.0.0.1";
  const executor = params.tx ?? db;

  await executor.insert(auditLogsTable).values({
    procedure: params.procedure,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId ?? null,
    summary: params.summary,
    actorUserId: op?.id ?? null,
    actorName: op?.fullName ?? params.actorName ?? "System",
    actorEmail: op?.email ?? null,
    actorRole: op?.role ?? "system",
    detailsJson: params.details ? JSON.stringify(params.details) : null,
    ipAddress: ip,
  });
}
