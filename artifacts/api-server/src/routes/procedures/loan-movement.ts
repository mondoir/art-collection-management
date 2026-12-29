// What a loan's change of status does to where its works are. Runs inside the
// caller's transaction, after the change has been validated and written.
import type { Request } from "express";
import { db, artworksTable, loansTable } from "@workspace/db";

export interface LoanMovement {
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0];
  req: Request;
  raw: Record<string, unknown>;
  row: typeof loansTable.$inferSelect;
  targetArtIds: number[];
  targetArts: Pick<typeof artworksTable.$inferSelect, "id" | "currentLocationId" | "normalLocationId">[];
  todayDate: string;
  actorName: string;
}
