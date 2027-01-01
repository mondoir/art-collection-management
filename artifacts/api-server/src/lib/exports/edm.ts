// Europeana Data Model, external RDF/XML: one object, its aggregation and picture.
import { el, escape, leaf, link } from "./xml";
import { makersOf, namesIn, type ExportRecord, type ExportSource } from "./record";

export const EDM_NS = 'xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:edm="http://www.europeana.eu/schemas/edm/" xmlns:ore="http://www.openarchives.org/ore/terms/"';

/** Europeana's kinds. A record here describes an object shown as a picture. */
const TYPE = "IMAGE";

/** The parts of one record, without the surrounding rdf:RDF element. */
function parts(record: ExportRecord, source: ExportSource) {
  const about = `${source.address}/api/oai/record/${record.registerId}`;
  const lang = { "xml:lang": source.language };
  const refOrText = (name: string, entry: { label: string; uri: string | null }) => (entry.uri ? link(name, entry.uri) : leaf(name, entry.label, lang));
  const cho = el("edm:ProvidedCHO", [
    ...makersOf(record).map((maker) => leaf("dc:creator", maker.label)),
    leaf("dc:date", record.date),
    leaf("dc:description", record.description, lang),
    leaf("dc:format", record.dimensions, lang),
    leaf("dc:identifier", record.number),
    leaf("dc:rights", record.rightsHolder),
    ...namesIn(record, "subject", "depicted").map((n) => refOrText("dc:subject", n)),
    leaf("dc:title", record.title, lang),
    leaf("dc:type", record.classification, lang),
    ...namesIn(record, "object_type").map((n) => refOrText("dc:type", n)),
    ...record.otherTitles.map((title) => leaf("dcterms:alternative", title, lang)),
    ...namesIn(record, "material", "technique").map((n) => refOrText("dcterms:medium", n)),
    record.materials && !namesIn(record, "material").length ? leaf("dcterms:medium", record.materials, lang) : "",
    ...(namesIn(record, "made_at").length ? namesIn(record, "made_at").map((n) => refOrText("dcterms:spatial", n)) : [leaf("dcterms:spatial", record.place, lang)]),
    leaf("dcterms:temporal", record.period, lang),
    leaf("edm:type", TYPE),
  ], { "rdf:about": about });
  return [
    cho,
    `<edm:WebResource rdf:about="${escape(record.imageUrl ?? "")}">${link("edm:rights", record.rightsUri)}</edm:WebResource>`,
    el("ore:Aggregation", [
      link("edm:aggregatedCHO", about),
      leaf("edm:dataProvider", source.organisation),
      link("edm:isShownBy", record.imageUrl),
      leaf("edm:provider", source.organisation),
      link("edm:rights", record.rightsUri),
    ], { "rdf:about": `${about}#aggregation` }),
  ];
}

/** One rdf:RDF for one record, as harvesting needs it. */
export const edm = (record: ExportRecord, source: ExportSource) => el("rdf:RDF", parts(record, source), {
  "xmlns:rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#", "xmlns:dc": "http://purl.org/dc/elements/1.1/", "xmlns:dcterms": "http://purl.org/dc/terms/",
  "xmlns:edm": "http://www.europeana.eu/schemas/edm/", "xmlns:ore": "http://www.openarchives.org/ore/terms/",
});

/** A download holds one rdf:RDF for each record, as Europeana ingests them. */
export const edmDocument = (items: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<records>\n${items}</records>\n`;
export const EDM_READY = (record: ExportRecord) => !!record.imageUrl && !!record.rightsUri;
