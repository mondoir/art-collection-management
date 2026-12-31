// The one list of record kinds and the roles each may have on a work.
export const AUTHORITY_KINDS = ["person", "organisation", "place", "term", "series"];
export const AUTHORITY_ROLES = {
  maker: ["person", "organisation"],
  associated: ["person", "organisation"],
  made_at: ["place"],
  depicted: ["person", "organisation", "place"],
  subject: ["person", "organisation", "place", "term"],
  material: ["term"],
  technique: ["term"],
  object_type: ["term"],
  style: ["term"],
  series: ["series"],
};
export const rolesFor = (kind) => Object.keys(AUTHORITY_ROLES).filter((role) => AUTHORITY_ROLES[role].includes(kind));
/** How two names are compared: never enough on its own to say they mean the same. */
export const nameKey = (name) => String(name ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("und");
