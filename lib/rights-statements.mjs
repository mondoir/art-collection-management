// The fixed rights statements Europeana accepts, by their official addresses
// and names. The names are identifiers and are not translated.
export const RIGHTS_URIS = [
  { uri: "http://creativecommons.org/publicdomain/mark/1.0/", name: "Public Domain Mark" },
  { uri: "http://creativecommons.org/publicdomain/zero/1.0/", name: "CC0 1.0" },
  { uri: "http://creativecommons.org/licenses/by/4.0/", name: "CC BY 4.0" },
  { uri: "http://creativecommons.org/licenses/by-sa/4.0/", name: "CC BY-SA 4.0" },
  { uri: "http://creativecommons.org/licenses/by-nd/4.0/", name: "CC BY-ND 4.0" },
  { uri: "http://creativecommons.org/licenses/by-nc/4.0/", name: "CC BY-NC 4.0" },
  { uri: "http://creativecommons.org/licenses/by-nc-sa/4.0/", name: "CC BY-NC-SA 4.0" },
  { uri: "http://creativecommons.org/licenses/by-nc-nd/4.0/", name: "CC BY-NC-ND 4.0" },
  { uri: "http://rightsstatements.org/vocab/NoC-NC/1.0/", name: "No Copyright - Non-Commercial Use Only" },
  { uri: "http://rightsstatements.org/vocab/NoC-OKLR/1.0/", name: "No Copyright - Other Known Legal Restrictions" },
  { uri: "http://rightsstatements.org/vocab/InC/1.0/", name: "In Copyright" },
  { uri: "http://rightsstatements.org/vocab/InC-EDU/1.0/", name: "In Copyright - Educational Use Permitted" },
  { uri: "http://rightsstatements.org/vocab/InC-OW-EU/1.0/", name: "In Copyright - EU Orphan Work" },
  { uri: "http://rightsstatements.org/vocab/CNE/1.0/", name: "Copyright Not Evaluated" },
];
export const isRightsUri = (uri) => RIGHTS_URIS.some((entry) => entry.uri === uri);
