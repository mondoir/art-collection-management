// Country and currency names in the reader's language. What is stored stays the
// English country name and the ISO 4217 code; only the label changes.
import { uiLanguage } from "./phrase.ts";

// Countries listed under a wording the platform does not use itself.
const CODES: Record<string, string> = {
  "Cabo Verde": "CV", Congo: "CG", "Democratic Republic of the Congo": "CD", Myanmar: "MM",
  Palestine: "PS", "Saint Vincent and the Grenadines": "VC", Turkey: "TR",
};
const plain = (name: string) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/\bst\.?\s/g, "saint ").replace(/[^a-z]/g, "");
let regions: Map<string, string> | null = null;
function regionCode(english: string) {
  if (CODES[english]) return CODES[english];
  if (!regions) {
    regions = new Map();
    const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
    for (let a = 65; a <= 90; a++)
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        const name = names.of(code);
        if (name && !regions.has(plain(name))) regions.set(plain(name), code);
      }
  }
  return regions.get(plain(english));
}

function displayName(type: "region" | "currency", code: string) {
  try {
    return new Intl.DisplayNames([uiLanguage()], { type, fallback: "none" }).of(code);
  } catch {
    // A custom language code the platform does not know keeps the English name.
    return undefined;
  }
}

export function countryName(english: string): string {
  if (uiLanguage() === "en") return english;
  const code = regionCode(english);
  return (code && displayName("region", code)) || english;
}
export const currencyName = (code: string, english: string): string => (uiLanguage() === "en" ? english : (displayName("currency", code) ?? english));
/** For a list: by the name the reader sees. */
export const countriesByName = (english: readonly string[]) =>
  english.map((value) => ({ value, label: countryName(value) })).sort((a, b) => a.label.localeCompare(b.label, uiLanguage()));
