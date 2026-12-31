// CIDOC CRM 7.1, as RDF/XML.
import { el, leaf, link } from "./xml";
import { makersOf, namesIn, type ExportRecord, type ExportSource } from "./record";

export const CRM_NS = 'xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" xmlns:crm="http://www.cidoc-crm.org/cidoc-crm/"';

export function crm(record: ExportRecord, source: ExportSource) {
  const about = `urn:uuid:${record.registerId}`;
  const node = (property: string, type: string, content: string[], id?: string | null) =>
    el(`crm:${property}`, [el(`crm:${type}`, content.filter(Boolean).length ? content : [], { "rdf:about": id })]);
  const named = (property: string, type: string, label: string | null, uri?: string | null) =>
    label ? node(property, type, [leaf("rdfs:label", label)], uri) : "";
  const title = (value: string) => node("P102_has_title", "E35_Title", [leaf("crm:P190_has_symbolic_content", value)]);
  const size = (label: string, value: string | null) =>
    value ? node("P43_has_dimension", "E54_Dimension", [leaf("rdfs:label", label), leaf("crm:P90_has_value", value, { "rdf:datatype": "http://www.w3.org/2001/XMLSchema#decimal" }), named("P91_has_unit", "E58_Measurement_Unit", "cm")]) : "";
  const production = [
    ...makersOf(record).map((maker) => named("P14_carried_out_by", maker.kind === "organisation" ? "E74_Group" : "E21_Person", maker.label, maker.uri)),
    record.date ? node("P4_has_time-span", "E52_Time-Span", [leaf("rdfs:label", record.date)]) : "",
    ...(namesIn(record, "made_at").length ? namesIn(record, "made_at").map((n) => named("P7_took_place_at", "E53_Place", n.label, n.uri)) : [named("P7_took_place_at", "E53_Place", record.place)]),
    ...namesIn(record, "technique").map((n) => named("P32_used_general_technique", "E55_Type", n.label, n.uri)),
  ].filter(Boolean);
  return el("crm:E22_Human-Made_Object", [
    leaf("rdfs:label", record.title),
    node("P1_is_identified_by", "E42_Identifier", [leaf("crm:P190_has_symbolic_content", record.number)]),
    title(record.title), ...record.otherTitles.map(title),
    named("P2_has_type", "E55_Type", record.classification),
    ...namesIn(record, "object_type", "style").map((n) => named("P2_has_type", "E55_Type", n.label, n.uri)),
    ...(namesIn(record, "material").length ? namesIn(record, "material").map((n) => named("P45_consists_of", "E57_Material", n.label, n.uri)) : []),
    leaf("crm:P3_has_note", record.materials),
    leaf("crm:P3_has_note", record.description),
    leaf("crm:P3_has_note", record.edition),
    size("height", record.heightCm), size("width", record.widthCm), size("depth", record.depthCm),
    ...namesIn(record, "depicted").map((n) => named("P62_depicts", "E1_CRM_Entity", n.label, n.uri)),
    ...(namesIn(record, "subject").length ? [node("P128_carries", "E73_Information_Object", namesIn(record, "subject").map((n) => named("P129_is_about", "E1_CRM_Entity", n.label, n.uri)))] : []),
    production.length ? node("P108i_was_produced_by", "E12_Production", production) : "",
    record.rightsUri || record.rightsText ? node("P104_is_subject_to", "E30_Right", [leaf("rdfs:label", record.rightsText ?? record.rightsUri), link("rdfs:seeAlso", record.rightsUri)]) : "",
    record.imageUrl ? link("crm:P138i_has_representation", record.imageUrl) : "",
    // Published ownership history, oldest first. An unknown period names no owner.
    ...record.provenance.map((entry) => node("P24i_changed_ownership_through", "E8_Acquisition", [
      leaf("rdfs:label", [entry.method, entry.certainty].join("; ")),
      named("P22_transferred_title_to", "E39_Actor", entry.owner || null, entry.uri),
      entry.dateFrom || entry.dateTo ? node("P4_has_time-span", "E52_Time-Span", [leaf("rdfs:label", `${entry.dateFrom ?? "?"} to ${entry.dateTo ?? "?"}`)]) : "",
      named("P7_took_place_at", "E53_Place", entry.place),
      leaf("crm:P3_has_note", entry.source),
    ])),
    named("P50_has_current_keeper", "E74_Group", source.organisation),
  ], { "rdf:about": about });
}

export const crmDocument = (items: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<rdf:RDF ${CRM_NS}>\n${items}</rdf:RDF>\n`;
