import { say } from "./i18n/phrase";

type Place = { code: string; name: string; locationType?: string | null };

// The server makes a code and a name for a borrower's site. The code means
// nothing to a reader, and the ending of the name is translated on screen.
const GENERATED_CODE = /^EXT-[A-Z0-9]*-[0-9A-F]{8}$/;
const SITE_SUFFIX = / \(External Loan\)$/;

export const locationName = (name: string): string =>
  SITE_SUFFIX.test(name) ? `${name.replace(SITE_SUFFIX, "")} (${say("External Loan")})` : name;

export const locationLabel = (place: Place): string =>
  place.locationType === "external_loan" && GENERATED_CODE.test(place.code)
    ? locationName(place.name)
    : `${place.code} : ${locationName(place.name)}`;
