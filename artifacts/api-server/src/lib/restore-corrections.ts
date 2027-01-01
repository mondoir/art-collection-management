// A restore writes archived rows as they were, so a correction that a database
// migration made once has to be made again for an archive that predates it.
import { locationWord } from "../../../../lib/catalogue-vocabulary.mjs";

type Row = Record<string, unknown>;
// The places migration 0063 corrected works at. "vault" and "storage" are words
// only the faulty screens stored; the others are also valid today.
const STALE = ["vault", "storage"];
const VALID = ["quarantine", "transit", "offsite", "office"];
const olderThan121 = (version: string) =>
  version.replace(/^v/, "").localeCompare("1.2.1", "en", { numeric: true }) < 0;

/** The location words and custody statuses of migration 0063, applied to archived rows. */
export function correctArchivedLocations(data: { locations?: Row[]; artworks?: Row[] }, appVersion: string) {
  const types = olderThan121(appVersion) ? [...STALE, ...VALID] : STALE;
  const wrong = new Set((data.locations ?? []).filter((place) => types.includes(String(place["locationType"]))).map((place) => place["id"]));
  for (const work of data.artworks ?? [])
    if (!work["deletedAt"] && wrong.has(work["currentLocationId"]) && (work["status"] === "on_display" || work["status"] === "in_conservation"))
      work["status"] = "in_storage";
  for (const place of data.locations ?? []) {
    place["locationType"] = locationWord(place["locationType"] as string);
    place["securityTier"] = locationWord(place["securityTier"] as string);
  }
}
