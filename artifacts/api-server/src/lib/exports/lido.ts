// LIDO 1.1. Element order follows the schema.
import { el, escape, leaf } from "./xml";
import { makersOf, namesIn, type ExportRecord, type ExportSource, type Name } from "./record";

export const LIDO_NS = 'xmlns:lido="http://www.lido-schema.org" xmlns:skos="http://www.w3.org/2004/02/skos/core#"';

export function lido(record: ExportRecord, source: ExportSource) {
  const term = (value: string | null) => leaf("lido:term", value);
  const appellation = (value: string) => el("lido:appellationValue", escape(value));
  const concept = (uri: string | null) => leaf("lido:conceptID", uri, { "lido:type": "http://terminology.lido-schema.org/lido00099" });
  const named = (wrapper: string, name: Pick<Name, "label" | "uri">) => el(wrapper, [concept(name.uri), term(name.label)]);
  const actor = makersOf(record).map((maker) => el("lido:eventActor", [el("lido:actorInRole", [
    el("lido:actor", [leaf("lido:actorID", maker.uri, { "lido:type": "http://terminology.lido-schema.org/lido00099" }), el("lido:nameActorSet", [appellation(maker.label)])]),
  ])]));
  const places = [...namesIn(record, "made_at").map((n) => ({ label: n.label, uri: n.uri })), ...(record.place && !namesIn(record, "made_at").length ? [{ label: record.place, uri: null }] : [])];
  const materials = [...namesIn(record, "material", "technique")];
  const event = el("lido:event", [
    el("lido:eventType", [concept("http://terminology.lido-schema.org/lido00007"), term("Production")]),
    ...actor,
    record.date ? el("lido:eventDate", [leaf("lido:displayDate", record.date)]) : "",
    record.period ? el("lido:periodName", [term(record.period)]) : "",
    ...namesIn(record, "style").map((n) => named("lido:periodName", n)),
    ...places.map((p) => el("lido:eventPlace", [el("lido:place", [leaf("lido:placeID", p.uri, { "lido:type": "http://terminology.lido-schema.org/lido00099" }), el("lido:namePlaceSet", [appellation(p.label)])])])),
    el("lido:eventMaterialsTech", [leaf("lido:displayMaterialsTech", record.materials),
      materials.length ? el("lido:materialsTech", materials.map((m) => el("lido:termMaterialsTech", [concept(m.uri), term(m.label)], { "lido:type": m.role === "material" ? "material" : "technique" }))) : ""]),
  ]);
  // One event for each published owner, oldest first.
  const owned = record.provenance.map((entry) => el("lido:eventSet", [
    leaf("lido:displayEvent", [entry.owner || "Ownership unknown", entry.method, entry.certainty, entry.source].filter(Boolean).join("; ")),
    el("lido:event", [
      el("lido:eventType", [term("Provenance")]),
      entry.owner ? el("lido:eventActor", [el("lido:actorInRole", [el("lido:actor", [leaf("lido:actorID", entry.uri, { "lido:type": "http://terminology.lido-schema.org/lido00099" }), el("lido:nameActorSet", [appellation(entry.owner)])])])]) : "",
      entry.dateFrom || entry.dateTo ? el("lido:eventDate", [leaf("lido:displayDate", `${entry.dateFrom ?? "?"} to ${entry.dateTo ?? "?"}`)]) : "",
      entry.place ? el("lido:eventPlace", [el("lido:place", [el("lido:namePlaceSet", [appellation(entry.place)])])]) : "",
      el("lido:eventMethod", [term(entry.method)]),
    ]),
  ]));
  const measure = (type: string, value: string | null) =>
    value ? el("lido:measurementsSet", [leaf("lido:measurementType", type), leaf("lido:measurementUnit", "cm"), leaf("lido:measurementValue", value)]) : "";
  const subjects = namesIn(record, "subject", "depicted");
  const workType = [record.classification ? el("lido:objectWorkType", [term(record.classification)]) : "", ...namesIn(record, "object_type").map((n) => named("lido:objectWorkType", n))];

  return el("lido:lido", [
    leaf("lido:lidoRecID", record.registerId, { "lido:type": "local" }),
    el("lido:descriptiveMetadata", [
      el("lido:objectClassificationWrap", [el("lido:objectWorkTypeWrap", workType)]),
      el("lido:objectIdentificationWrap", [
        el("lido:titleWrap", [record.title, ...record.otherTitles].map((title, i) => el("lido:titleSet", [el("lido:appellationValue", escape(title), { "lido:pref": i ? "http://terminology.lido-schema.org/lido00170" : "http://terminology.lido-schema.org/lido00169" })]))),
        el("lido:repositoryWrap", [el("lido:repositorySet", [el("lido:repositoryName", [el("lido:legalBodyName", [appellation(source.organisation)])]), leaf("lido:workID", record.number)])]),
        record.edition ? el("lido:displayStateEditionWrap", [leaf("lido:displayEdition", record.edition)]) : "",
        record.description ? el("lido:objectDescriptionWrap", [el("lido:objectDescriptionSet", [leaf("lido:descriptiveNoteValue", record.description)])]) : "",
        el("lido:objectMeasurementsWrap", record.dimensions || record.heightCm || record.widthCm || record.depthCm
          ? [el("lido:objectMeasurementsSet", [leaf("lido:displayObjectMeasurements", record.dimensions ?? [record.heightCm, record.widthCm, record.depthCm].filter(Boolean).join(" x ") + " cm"),
              record.heightCm || record.widthCm || record.depthCm ? el("lido:objectMeasurements", [measure("height", record.heightCm), measure("width", record.widthCm), measure("depth", record.depthCm)]) : ""])]
          : []),
      ]),
      el("lido:eventWrap", [el("lido:eventSet", [event]), ...owned]),
      subjects.length ? el("lido:objectRelationWrap", [el("lido:subjectWrap", [el("lido:subjectSet", [el("lido:subject", subjects.map((s) => named("lido:subjectConcept", s)))])])]) : "",
    ], { "xml:lang": source.language }),
    el("lido:administrativeMetadata", [
      record.rightsUri || record.rightsText || record.creditLine ? el("lido:rightsWorkWrap", [el("lido:rightsWorkSet", [
        record.rightsUri || record.rightsText ? el("lido:rightsType", [concept(record.rightsUri), term(record.rightsText ?? record.rightsUri)]) : "",
        record.rightsHolder ? el("lido:rightsHolder", [el("lido:legalBodyName", [appellation(record.rightsHolder)])]) : "",
        leaf("lido:creditLine", record.creditLine),
      ])]) : "",
      el("lido:recordWrap", [
        leaf("lido:recordID", record.registerId, { "lido:type": "local" }),
        el("lido:recordType", [term("item")]),
        el("lido:recordSource", [el("lido:legalBodyName", [appellation(source.organisation)])]),
        el("lido:recordInfoSet", [leaf("lido:recordMetadataDate", record.updated)]),
      ]),
      record.imageUrl ? el("lido:resourceWrap", [el("lido:resourceSet", [
        el("lido:resourceRepresentation", [leaf("lido:linkResource", record.imageUrl)]),
        record.rightsUri ? el("lido:rightsResource", [el("lido:rightsType", [concept(record.rightsUri), term(record.rightsUri)])]) : "",
      ])]) : "",
    ], { "xml:lang": source.language }),
  ]);
}

export const lidoDocument = (items: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<lido:lidoWrap ${LIDO_NS}>\n${items}</lido:lidoWrap>\n`;
