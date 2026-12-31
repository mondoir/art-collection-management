// VRA Core 4.0. Sets and their order follow the schema.
import { el, escape, leaf } from "./xml";
import { makersOf, namesIn, type ExportRecord, type ExportSource } from "./record";

export function vra(record: ExportRecord, source: ExportSource) {
  const set = (name: string, items: string[]) => el(`vra:${name}Set`, items);
  const terms = (name: string, values: (string | null)[]) => set(name, values.map((value) => leaf(`vra:${name}`, value)));
  const measure = (type: string, value: string | null) => leaf("vra:measurements", value, { type, unit: "cm" });
  return el("vra:work", [
    set("agent", makersOf(record).map((maker) => el("vra:agent", [el("vra:name", escape(maker.label), { type: maker.kind === "organisation" ? "corporate" : "personal" })]))),
    terms("culturalContext", [record.period]),
    record.date ? set("date", [el("vra:date", [leaf("vra:earliestDate", record.date)], { type: "creation" })]) : "",
    terms("description", [record.description]),
    set("location", [el("vra:location", [el("vra:name", escape(source.organisation), { type: "corporate" }), leaf("vra:refid", record.number, { type: "accession" })], { type: "repository" }),
      ...(record.place ? [el("vra:location", [el("vra:name", escape(record.place), { type: "geographic" })], { type: "creation" })] : [])]),
    terms("material", namesIn(record, "material").length ? namesIn(record, "material").map((n) => n.label) : [record.materials]),
    set("measurements", [leaf("vra:measurements", record.dimensions, { type: "dimensions" }), measure("height", record.heightCm), measure("width", record.widthCm), measure("depth", record.depthCm)]),
    set("rights", record.rightsUri || record.rightsText ? [el("vra:rights", [leaf("vra:rightsHolder", record.rightsHolder), leaf("vra:text", record.rightsText ?? record.rightsUri)], { type: record.rightsUri?.includes("publicdomain") ? "publicDomain" : "other", href: record.rightsUri })] : []),
    set("stateEdition", record.edition ? [el("vra:stateEdition", [leaf("vra:name", record.edition)], { type: "edition" })] : []),
    terms("stylePeriod", namesIn(record, "style").map((n) => n.label)),
    set("subject", namesIn(record, "subject", "depicted").map((n) => el("vra:subject", [leaf("vra:term", n.label)]))),
    terms("technique", namesIn(record, "technique").map((n) => n.label)),
    set("title", [record.title, ...record.otherTitles].map((title, i) => leaf("vra:title", title, { pref: i ? "false" : "true" }))),
    set("worktype", [leaf("vra:worktype", record.classification), ...namesIn(record, "object_type").map((n) => leaf("vra:worktype", n.label))]),
  ], { id: `w_${record.registerId}`, refid: record.registerId, source: source.organisation });
}

export const vraDocument = (items: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<vra:vra xmlns:vra="http://www.vraweb.org/vracore4.htm">\n${items}</vra:vra>\n`;
