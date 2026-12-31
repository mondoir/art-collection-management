// The notes published with an offered release, to show before anything is asked
// for. For reading only: nothing here takes part in deciding what is installed.
import { releaseRepository } from "../../../../lib/release-identity.mjs";
import { readReleases, releasesBetween, type ReleaseNote } from "../../../../lib/release-notes.mjs";
import { outbound } from "./pinned-https";

const known = new Map<string, ReleaseNote[]>();

/** Every release after `installed` up to `offered`, or null when the notes cannot be had. */
export async function releaseNotesSince(installed: string, offered: string, fetchImpl: typeof fetch = outbound.github): Promise<ReleaseNote[] | null> {
  let all = known.get(offered);
  if (!all) {
    try {
      // The file as it stood at the release's own tag, without following a redirect.
      const token = process.env["MONDOIR_GITHUB_TOKEN"]?.trim();
      const res = await fetchImpl(`https://api.github.com/repos/${releaseRepository}/contents/lib/release-notes.json?ref=v${encodeURIComponent(offered)}`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "Mondoir-Collection-Manager", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status !== 200) return null;
      const file = (await res.json()) as { encoding?: unknown; content?: unknown };
      if (file.encoding !== "base64" || typeof file.content !== "string") return null;
      all = readReleases(JSON.parse(Buffer.from(file.content, "base64").toString("utf8")));
    } catch {
      return null;
    }
    // Notes that do not include the release they were published with are not its notes.
    if (all[0]?.version !== offered) return null;
    known.clear();
    known.set(offered, all);
  }
  return releasesBetween(all, installed, offered);
}
