import { createHash } from "node:crypto";
import { Router, type IRouter, type RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { db, valuationsTable } from "@workspace/db";
import { textSender } from "../lib/send-text";
import { recordAuditEvent } from "../lib/audit";
import { requirePermission } from "../lib/auth";
import {
  readEvery,
  readPage,
  snapshot,
  type Ledger,
} from "../lib/ledgers/ledger";
import { LEDGERS, type LedgerName } from "../lib/ledgers/definitions";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const open: RequestHandler = (_req, _res, next) => next();
const allowed = (ledger: Ledger) =>
  ledger.permission ? requirePermission(ledger.permission) : open;

/** Working lists: one bounded page, with the total in the headers. */
for (const name of ["movements", "entry-exits", "condition-reports", "valuations", "audit-logs"] as const) {
  const ledger: Ledger = LEDGERS[name];
  router.get(`/${name}`, allowed(ledger), async (req, res) => {
    res.json((await readPage(ledger, req, res)).items);
  });
}
/** Exact totals of the appraisal ledger, which a page of it cannot give. */
router.get("/valuations/totals", requirePermission("canViewValuations"), async (_req, res) => {
  const v = valuationsTable;
  res.setHeader("Cache-Control", "private, no-store");
  res.json(
    await db
      .select({
        valuationType: v.valuationType,
        currency: v.currency,
        total: sql<string>`sum(${v.amountAed})::text`,
      })
      .from(v)
      .groupBy(v.valuationType, v.currency)
      .orderBy(v.valuationType, v.currency),
  );
});

/** Report previews: a bounded page of the register that the complete report contains. */
for (const name of ["register", "loans", "audit-logs"] as const) {
  const ledger: Ledger = LEDGERS[name];
  router.get(`/reports/${name}`, allowed(ledger), async (req, res) => {
    const { items, total } = await readPage(ledger, req, res);
    const generatedAt = new Date().toISOString();
    res.json({
      ...(ledger.scope ? { scope: ledger.scope(req), asOf: generatedAt } : {}),
      generatedAt,
      totalCount: total,
      items,
    });
  });
}

/**
 * The complete official report, never clipped. One JSON value a line: a header
 * with the expected count, one line a record, and a last line that states the
 * count and the SHA-256 of the record lines. A reply without that last line is
 * an interrupted report.
 */
const complete = (name: LedgerName): RequestHandler => async (req, res, next) => {
  const ledger: Ledger = LEDGERS[name];
  const gone = new AbortController();
  res.once("close", () => gone.abort());
  const send = textSender(res, gone.signal);
  try {
    const where = ledger.where(req);
    await recordAuditEvent({
      req,
      procedure: "Documentation Planning",
      action: "EXPORT_REPORT",
      entityType: "system",
      summary: `Requested the complete ${name} report.`,
    });
    const ending = await snapshot(async (tx) => {
      const expected = await tx.$count(ledger.table, where);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Total-Count", String(expected));
      res.type("application/x-ndjson");
      await send(
        JSON.stringify({
          schema: "mondoir-report-v1",
          report: name,
          scope: ledger.scope?.(req),
          generatedAt: new Date().toISOString(),
          totalCount: expected,
        }) + "\n",
      );
      const hash = createHash("sha256");
      let count = 0;
      for await (const row of readEvery(ledger, req, tx, gone.signal)) {
        const line = JSON.stringify(row) + "\n";
        hash.update(line);
        await send(line);
        count++;
      }
      if (count !== expected) throw new Error("Incomplete report");
      return { complete: true, count, sha256: hash.digest("hex") };
    });
    // Only after the snapshot has ended without an error.
    res.end(JSON.stringify(ending) + "\n");
  } catch (error) {
    if (!res.headersSent && !res.destroyed) return next(error);
    if (!res.destroyed)
      logger.error({ requestId: req.id, report: name }, "Report interrupted");
    res.destroy();
  }
};
for (const name of Object.keys(LEDGERS) as LedgerName[])
  router.get(`/reports/${name}/complete`, allowed(LEDGERS[name]), complete(name));

export default router;
