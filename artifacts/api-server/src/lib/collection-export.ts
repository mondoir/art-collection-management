import { projections } from "./effective-records";
import type { RequestHandler, Request } from "express";
import { logger } from "./logger";
import { getTableColumns, sql, and } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db, orgSettingsTable } from "@workspace/db";
import { visible } from "./document-policy";
import { recordAuditEvent } from "./audit";
import { ARCHIVE_DATASET_MANIFEST } from "./backup-manifest";
import type { Tx } from "./publication-policy";
import { evidence } from "./evidence-export";
import { exportFiles } from "./export-files";
import { textSender } from "./send-text";
import { mediaAdmission } from "./media-admission";
const scope = new Set([
  "artworks",
  "locations",
  "counterparties",
  "authorities",
  "artworkAuthorities",
  "artworkRelations",
  "artworkDescriptions",
  "provenanceEntries",
  "shipments",
  "insuranceClaims",
  "insuranceClaimObjects",
  "exhibitions",
  "exhibitionVenues",
  "exhibitionObjects",
  "exhibitionRecords",
  "movements",
  "conditionReports",
  "loans",
  "loanObjects",
  "valuations",
  "entryExits",
  "entryExitObjects",
  "acquisitions",
  "locationAudits",
  "incidents",
  "documentationPlans",
  "documentAssets",
  "mediaAssets",
  "collectionUses",
  "insurancePolicies",
  "emergencyPlans",
  "conservationTreatments",
  "collectionReviews",
  "reproductionRecords",
  "migrationBatches",
  "orgSettings",
  "auditLogs",
  "checklistProgress",
]);
const excluded = new Set([
  "dataBase64",
  "displayDataBase64",
  "thumbDataBase64",
  "storagePath",
  "displayPath",
  "thumbPath",
  "detailsJson",
  "ipAddress",
  "actorEmail",
  "uploadedByEmail",
]);
const institutional = "evidence",
  portable = "portable",
  metadata = "metadata";
const batch = 50;
async function* rows(
  tx: Tx,
  req: Request,
  { table, dataKey }: (typeof ARCHIVE_DATASET_MANIFEST)[number],
  signal: AbortSignal,
) {
  const fields: Record<string, AnyPgColumn> = Object.fromEntries(
    Object.entries(getTableColumns(table)).filter(
      ([name]) => !excluded.has(name),
    ),
  );
  const keys =
    dataKey === "loanObjects"
      ? ["loanId", "artworkId"]
      : dataKey === "entryExitObjects"
        ? ["entryExitId", "artworkId"]
        : dataKey === "artworkDescriptions"
          ? ["artworkId"]
          : ["id"];
  const order = keys.map((key) => fields[key]!);
  let last: Record<string, unknown> | undefined;
  while (true) {
    signal.throwIfAborted();
    const cursor = last
      ? sql`(${sql.join(order, sql`,`)}) > (${sql.join(
          keys.map((key) => sql`${last![key]}`),
          sql`,`,
        )})`
      : undefined;
    const page: Record<string, unknown>[] = await tx
      .select(dataKey === "artworks" ? { ...fields, ...projections } : fields)
      .from(table)
      .where(
        and(cursor, dataKey === "documentAssets" ? visible(req) : undefined),
      )
      .orderBy(...order)
      .limit(batch);
    for (const row of page) {
      if (dataKey === "valuations") {
        row.isWithdrawal = row.valuationType === "valuation_withdrawn";
        row.effectiveAmountAed = row.isWithdrawal ? null : row.amountAed;
      }
      yield row;
    }
    if (page.length < batch) return;
    last = page.at(-1);
  }
}
export const exportCollection: RequestHandler = async (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  const mode = req.query.mode ?? metadata;
  if (mode !== metadata && mode !== portable && mode !== institutional) {
    res.status(400).json({ error: "Choose metadata, portable or evidence." });
    return;
  }
  try {
    const signal = await mediaAdmission(req, res);
    const send = textSender(res, signal);
    await recordAuditEvent({
      req,
      procedure: "Documentation Planning",
      action: "EXPORT_ARCHIVE",
      entityType: "system",
      summary: `Requested ${mode} collection export.`,
    });
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`,
      );
      const [org] = await tx
        .select({ name: orgSettingsTable.organizationName })
        .from(orgSettingsTable)
        .limit(1);
      const header = {
        schema: `mondoir-${mode}-v1`,
        exportedAt: new Date().toISOString(),
        organizationName: org?.name ?? "Self-Hosted Collection",
      };
      res.attachment(`mondoir-${mode}-${header.exportedAt.slice(0, 10)}.json`);
      res.type("application/json");
      if (mode === institutional) {
        await send(JSON.stringify(header).slice(0, -1));
        for await (const part of evidence(tx, signal)) await send(part);
        return;
      }
      await send(JSON.stringify(header).slice(0, -1) + ',"data":{');
      const counts: Record<string, number> = {};
      let separator = "";
      for (const dataset of ARCHIVE_DATASET_MANIFEST) {
        const key = dataset.dataKey;
        if (!scope.has(key)) continue;
        await send(separator + JSON.stringify(key) + ":[");
        separator = ",";
        let n = 0;
        for await (const row of rows(tx, req, dataset, signal)) {
          await send((n++ ? "," : "") + JSON.stringify(row));
        }
        await send("]");
        counts[key] = n;
      }
      await send('},"counts":' + JSON.stringify(counts));
      if (mode === portable) {
        await send(',"files":[');
        let files = 0;
        for await (const item of exportFiles(tx, req, signal)) {
          await send((files++ ? "," : "") + JSON.stringify(item));
        }
        if (files !== counts.mediaAssets! * 2 + counts.documentAssets!)
          throw Error("Incomplete export");
        await send('],"fileCount":' + files);
      }
    });
    res.end(',"complete":true}');
  } catch (error) {
    if (res.headersSent) {
      if (!res.destroyed)
        logger.error(
          { requestId: req.id, mode },
          "Collection export interrupted",
        );
      res.destroy();
    } else if (!res.destroyed) next(error);
  }
};
