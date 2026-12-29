// Screen text that has no key of its own, translated by its English wording.
// English is the source, so a missing entry shows the English text.
type Table = Record<string, string>;

const cache = new Map<string, Table>();
let table: Table = {};
let wanted = "en";

export async function loadPhrases(lang: string): Promise<void> {
  wanted = lang;
  if (lang !== "en" && !cache.has(lang)) {
    // A custom language has no file here and keeps the English wording.
    const loaded = await import(`./phrases/${lang}.json`).catch(() => null);
    if (loaded) cache.set(lang, loaded.default as Table);
  }
  // A slower, earlier choice must not replace a later one.
  if (wanted === lang) table = cache.get(lang) ?? {};
  await loadServer(lang);
}

export function say(english: string, params?: Record<string, unknown>): string {
  const text = table[english] ?? english;
  return params ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name] ?? "") : whole)) : text;
}

type Pattern = { match: RegExp; english: string; weight: number };
let server: Table = {};
let patterns: Pattern[] | null = null;
const serverCache = new Map<string, Table>();

async function loadServer(lang: string) {
  if (lang !== "en" && !serverCache.has(lang)) {
    const loaded = await import(`./server/${lang}.json`).catch(() => null);
    if (loaded) serverCache.set(lang, loaded.default as Table);
  }
  if (wanted !== lang) return;
  server = serverCache.get(lang) ?? {};
  patterns = null;
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function compile(): Pattern[] {
  return Object.keys(server)
    .filter((english) => english.includes("{p0}"))
    .map((english) => ({
      english,
      match: new RegExp(`^${english.split(/\{p\d\}/).map(escaped).join("([\\s\\S]*?)")}$`),
      weight: english.replace(/\{p\d\}/g, "").length,
    }))
    // A sentence made almost only of what is filled in would match anything.
    .filter((pattern) => pattern.weight >= 8)
    .sort((a, b) => b.weight - a.weight);
}

/**
 * A message from the server, in the reader's language. The English sentence is
 * its identity (see server-messages.ts); anything unknown is shown as sent.
 */
export function serverText(message: string, depth = 0): string {
  const exact = server[message];
  if (exact) return exact;
  for (const { match, english } of (patterns ??= compile())) {
    const found = match.exec(message);
    if (!found) continue;
    const values = found.slice(1).map((value) => (depth < 2 ? serverText(value, depth + 1) : value));
    return server[english]!.replace(/\{p(\d)\}/g, (_, n: string) => values[Number(n)] ?? "");
  }
  return message;
}

/** The language the screens are in. */
export const uiLanguage = () => wanted;
