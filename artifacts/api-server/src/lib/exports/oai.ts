// OAI-PMH 2.0, the way aggregators collect records.
import { and, sql, type SQL } from "drizzle-orm";
import { db, artworksTable } from "@workspace/db";
import { published } from "../publication-policy";
import { el, escape, leaf } from "./xml";
import { changedAt, hasPictureAndRights, makersOf, readRecords, type ExportRecord, type ExportSource } from "./record";
import { lido } from "./lido";
import { edm } from "./edm";

export const OAI_PAGE = 50;
const dc = (record: ExportRecord) => el("oai_dc:dc", [
  leaf("dc:title", record.title), ...makersOf(record).map((m) => leaf("dc:creator", m.label)), leaf("dc:date", record.date),
  leaf("dc:type", record.classification), leaf("dc:format", record.materials), leaf("dc:description", record.description),
  leaf("dc:identifier", record.number), leaf("dc:rights", record.rightsUri ?? record.rightsText),
], { "xmlns:oai_dc": "http://www.openarchives.org/OAI/2.0/oai_dc/", "xmlns:dc": "http://purl.org/dc/elements/1.1/" });

export const FORMATS = {
  oai_dc: { schema: "http://www.openarchives.org/OAI/2.0/oai_dc.xsd", namespace: "http://www.openarchives.org/OAI/2.0/oai_dc/", write: dc },
  lido: {
    schema: "http://lido-schema.org/schema/v1.1/lido-v1.1.xsd", namespace: "http://www.lido-schema.org",
    write: (r: ExportRecord, s: ExportSource) => el("lido:lidoWrap", [lido(r, s)], { "xmlns:lido": "http://www.lido-schema.org" }),
  },
  edm: { schema: "http://www.europeana.eu/schemas/edm/EDM.xsd", namespace: "http://www.europeana.eu/schemas/edm/", write: edm },
} as const;
type Prefix = keyof typeof FORMATS;

class OaiError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
const bad = (message: string) => new OaiError("badArgument", message);

const ALLOWED: Record<string, string[]> = {
  Identify: [], ListMetadataFormats: ["identifier"], ListSets: ["resumptionToken"], GetRecord: ["identifier", "metadataPrefix"],
  ListIdentifiers: ["metadataPrefix", "from", "until", "set", "resumptionToken"], ListRecords: ["metadataPrefix", "from", "until", "set", "resumptionToken"],
};

function day(value: string | undefined, end: boolean): string | undefined {
  if (value === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}Z)?$/.test(value) || Number.isNaN(Date.parse(value))) throw bad("dates are YYYY-MM-DD or YYYY-MM-DDThh:mm:ssZ.");
  return value.length === 10 ? `${value}T${end ? "23:59:59" : "00:00:00"}Z` : value;
}

type Cursor = { prefix: Prefix; from?: string; until?: string; offset: number };
const pack = (cursor: Cursor) => Buffer.from(JSON.stringify(cursor)).toString("base64url");
function unpack(token: string): Cursor {
  try {
    const c = JSON.parse(Buffer.from(token, "base64url").toString()) as Cursor;
    if (c.prefix in FORMATS && Number.isInteger(c.offset) && c.offset > 0) return { prefix: c.prefix, from: day(c.from, false), until: day(c.until, true), offset: c.offset };
  } catch { /* refused below */ }
  throw new OaiError("badResumptionToken", "that resumption token is not valid.");
}

function conditions(prefix: Prefix, from?: string, until?: string): SQL | undefined {
  return and(prefix === "edm" ? hasPictureAndRights : undefined,
    from ? sql`date_trunc('second', ${changedAt}) >= ${from}::timestamptz` : undefined,
    until ? sql`date_trunc('second', ${changedAt}) <= ${until}::timestamptz` : undefined);
}

/** The whole reply to one request. `source.address` is set: the caller checked. */
export async function oaiReply(source: ExportSource & { address: string; email: string }, args: Record<string, unknown>) {
  const base = `${source.address}/api/oai`;
  const repository = new URL(source.address).host;
  const identifierOf = (registerId: string) => `oai:${repository}:${registerId}`;
  const recordId = (identifier: string) => {
    const prefix = `oai:${repository}:`;
    const id = identifier.startsWith(prefix) ? identifier.slice(prefix.length) : "";
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new OaiError("idDoesNotExist", "there is no record with that identifier.");
    return id;
  };
  const header = (record: ExportRecord) => el("header", [leaf("identifier", identifierOf(record.registerId)), leaf("datestamp", record.updated)]);
  const whole = (record: ExportRecord, prefix: Prefix) => el("record", [header(record), el("metadata", [FORMATS[prefix].write(record, source)])]);
  const one = async (identifier: string, prefix?: Prefix) => {
    const { records } = await readRecords(source, { where: and(sql`${artworksTable.registerId} = ${recordId(identifier)}`, prefix === "edm" ? hasPictureAndRights : undefined), limit: 1 });
    if (!records[0]) throw new OaiError("idDoesNotExist", "there is no record with that identifier.");
    return records[0];
  };
  const formats = () => Object.entries(FORMATS).map(([prefix, f]) => el("metadataFormat", [leaf("metadataPrefix", prefix), leaf("schema", f.schema), leaf("metadataNamespace", f.namespace)]));
  const format = (value: string | undefined): Prefix => {
    if (!value) throw bad("metadataPrefix is required.");
    if (!Object.hasOwn(FORMATS, value)) throw new OaiError("cannotDisseminateFormat", "use oai_dc, lido or edm.");
    return value as Prefix;
  };

  let verb = "";
  let echo: Record<string, string> = {};
  let body: string;
  try {
    const given: Record<string, string> = {};
    for (const [key, value] of Object.entries(args)) {
      if (typeof value !== "string" || value.length > 600) throw bad("each argument is given once.");
      given[key] = value;
    }
    const { verb: asked = "", ...rest } = given;
    if (!Object.hasOwn(ALLOWED, asked)) throw new OaiError("badVerb", "the verb is missing or not known.");
    verb = asked;
    const unknown = Object.keys(rest).find((key) => !ALLOWED[verb]!.includes(key));
    if (unknown) throw bad("that argument is not allowed with this verb.");
    if (rest.resumptionToken !== undefined && Object.keys(rest).length > 1) throw bad("a resumption token is used alone.");
    echo = given;

    if (verb === "Identify") {
      const [first] = (await db.select({ at: sql<string | null>`min(${changedAt})` }).from(artworksTable).where(published));
      body = el("Identify", [leaf("repositoryName", source.organisation), leaf("baseURL", base), leaf("protocolVersion", "2.0"), leaf("adminEmail", source.email),
        leaf("earliestDatestamp", new Date(first?.at ?? 0).toISOString().replace(/\.\d{3}Z$/, "Z")), leaf("deletedRecord", "no"), leaf("granularity", "YYYY-MM-DDThh:mm:ssZ")]);
    } else if (verb === "ListMetadataFormats") {
      if (rest.identifier !== undefined) await one(rest.identifier);
      body = el(verb, formats());
    } else if (verb === "ListSets") {
      throw new OaiError("noSetHierarchy", "this repository has no sets.");
    } else if (verb === "GetRecord") {
      if (rest.identifier === undefined) throw bad("identifier is required.");
      const prefix = format(rest.metadataPrefix);
      body = el(verb, [whole(await one(rest.identifier, prefix), prefix)]);
    } else {
      if (rest.set !== undefined) throw new OaiError("noSetHierarchy", "this repository has no sets.");
      const cursor = rest.resumptionToken !== undefined ? unpack(rest.resumptionToken)
        : { prefix: format(rest.metadataPrefix), from: day(rest.from, false), until: day(rest.until, true), offset: 0 };
      const where = conditions(cursor.prefix, cursor.from, cursor.until);
      const { records } = await readRecords(source, { where, offset: cursor.offset, limit: OAI_PAGE + 1 });
      if (!records.length) throw new OaiError("noRecordsMatch", "no records match.");
      const page = records.slice(0, OAI_PAGE);
      // An empty token closes a list that was given in parts.
      const more = records.length > OAI_PAGE ? `<resumptionToken>${pack({ ...cursor, offset: cursor.offset + OAI_PAGE })}</resumptionToken>` : cursor.offset ? "<resumptionToken/>" : "";
      body = el(verb, [...page.map((r) => (verb === "ListRecords" ? whole(r, cursor.prefix) : header(r))), more]);
    }
  } catch (error) {
    if (!(error instanceof OaiError)) throw error;
    if (error.code === "badVerb" || error.code === "badArgument") echo = {};
    body = leaf("error", error.message, { code: error.code });
  }
  const request = Object.entries(echo).map(([key, value]) => ` ${key}="${escape(value)}"`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/">` +
    `<responseDate>${new Date().toISOString().replace(/\.\d{3}Z$/, "Z")}</responseDate><request${request}>${escape(base)}</request>${body}</OAI-PMH>\n`;
}
