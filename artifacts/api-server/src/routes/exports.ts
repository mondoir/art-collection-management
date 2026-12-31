// Catalogue files in museum formats, and the address aggregators harvest.
import express, { Router, type IRouter, type Request, type Response } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, artworksTable, mediaAssetsTable, orgSettingsTable } from "@workspace/db";
import { recordAuditEvent } from "../lib/audit";
import { requirePermission } from "../lib/auth";
import { mediaAdmission } from "../lib/media-admission";
import { derivative, metadata } from "../lib/media-derivatives";
import { published, publicColumns } from "../lib/publication-policy";
import { createRateLimiter } from "../lib/rate-limit";
import { textSender } from "../lib/send-text";
import { exportSource, hasPictureAndRights, readRecords, type ExportRecord, type ExportSource } from "../lib/exports/record";
import { lido, lidoDocument } from "../lib/exports/lido";
import { edm, edmDocument, EDM_READY } from "../lib/exports/edm";
import { vra, vraDocument } from "../lib/exports/vra";
import { crm, crmDocument } from "../lib/exports/crm";
import { oaiReply } from "../lib/exports/oai";

export const exportsAdminRouter: IRouter = Router();
export const harvestRouter: IRouter = Router();
const exportRefused = (statusCode: number, code: string, message: string) => Object.assign(new Error(message), { statusCode, code });

const FILES = {
  lido: { write: lido, wrap: lidoDocument, type: "application/xml", name: "lido.xml" },
  edm: { write: edm, wrap: edmDocument, type: "application/xml", name: "edm.xml" },
  vra: { write: vra, wrap: vraDocument, type: "application/xml", name: "vra-core.xml" },
  crm: { write: crm, wrap: crmDocument, type: "application/rdf+xml", name: "cidoc-crm.rdf" },
} satisfies Record<string, { write: (r: ExportRecord, s: ExportSource) => string; wrap: (items: string) => string; type: string; name: string }>;

exportsAdminRouter.get("/exports/standards", requirePermission("canMutateCatalogue"), async (req, res) => {
  const format = String(req.query["format"]) as keyof typeof FILES;
  if (!Object.hasOwn(FILES, format)) throw exportRefused(400, "VALIDATION_ERROR", "Choose LIDO, EDM, VRA Core or CIDOC CRM.");
  const source = await exportSource();
  if (format === "edm" && !source.address) throw exportRefused(409, "HARVESTING_OFF", "Turn on harvesting before making EDM files, so that their picture links work.");
  const file = FILES[format];
  const signal = await mediaAdmission(req, res);
  const send = textSender(res, signal);
  await recordAuditEvent({ req, procedure: "Documentation Planning", action: "EXPORT_STANDARD", entityType: "system", summary: `Requested ${format} export of published records.` });
  res.setHeader("Content-Type", `${file.type}; charset=utf-8`);
  res.setHeader("Content-Disposition", `attachment; filename="${file.name}"`);
  const [head, tail] = file.wrap("\u0000").split("\u0000") as [string, string];
  await send(head);
  for (let after = 0; ; ) {
    const { records, lastId } = await readRecords(source, { where: format === "edm" ? hasPictureAndRights : undefined, after, limit: 100 });
    const ready = format === "edm" ? records.filter(EDM_READY) : records;
    if (ready.length) await send(ready.map((record) => file.write(record, source)).join("\n") + "\n");
    if (records.length < 100) break;
    after = lastId;
  }
  res.end(tail);
});

const harvests = createRateLimiter({ windowMs: 60_000, max: 120, label: "harvesting" });
const pictures = createRateLimiter({ windowMs: 60_000, max: 300, label: "harvested pictures" });

/** Nothing here answers until an administrator has turned harvesting on. */
async function open(res: Response) {
  const [settings] = await db.select().from(orgSettingsTable).limit(1);
  if (settings?.harvestEnabled && settings.publicBaseUrl && settings.harvestEmail) return { ...(await exportSource()), email: settings.harvestEmail };
  res.status(404).json({ error: "Harvesting is not turned on.", code: "NOT_FOUND" });
  return null;
}

async function answer(req: Request, res: Response) {
  const source = await open(res);
  if (!source?.address) return;
  const args = req.method === "POST" ? (req.body ?? {}) : req.query;
  const reply = await oaiReply({ ...source, address: source.address }, args as Record<string, unknown>);
  res.setHeader("Content-Type", "text/xml; charset=utf-8");
  res.send(reply);
}
harvestRouter.get("/oai", harvests, answer);
harvestRouter.post("/oai", harvests, express.urlencoded({ extended: false, limit: "4kb" }), answer);

harvestRouter.get("/oai/image/:registerId", pictures, async (req, res) => {
  if (!(await open(res))) return;
  const [work] = await db.select(publicColumns).from(artworksTable)
    .where(and(sql`${artworksTable.registerId}::text = ${String(req.params["registerId"])}`, published)).limit(1);
  const signal = work?.approvedMedia ? await mediaAdmission(req, res, true) : null;
  const [media] = work?.approvedMedia
    ? await db.select(metadata).from(mediaAssetsTable).where(and(eq(mediaAssetsTable.artworkId, work.id), eq(mediaAssetsTable.id, work.approvedMedia))).orderBy(desc(mediaAssetsTable.createdAt)).limit(1)
    : [];
  if (!media || !signal) {
    res.status(404).json({ error: "Published artwork not found.", code: "NOT_FOUND" });
    return;
  }
  const buf = await derivative(media, "display", signal);
  res.setHeader("Content-Type", media.mimeType);
  res.setHeader("Content-Length", String(buf.length));
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(buf);
});

// The address that names a record: it sends a reader to the record itself.
harvestRouter.get("/oai/record/:registerId", harvests, async (req, res) => {
  const source = await open(res);
  if (!source?.address) return;
  const identifier = `oai:${new URL(source.address).host}:${String(req.params["registerId"])}`;
  res.redirect(303, `/api/oai?${new URLSearchParams({ verb: "GetRecord", metadataPrefix: "lido", identifier })}`);
});
