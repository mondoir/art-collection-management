// Reads the official release channel for information only. Nothing learned here
// is trusted for installation: the host updater verifies signatures itself.
// "Nothing newer" is an answer only when the repository has proved to be the
// official one. Everything else is an error, never an empty result.
import { latestReleaseUrl, releaseRepository, releaseRepositoryId, repositoryUrl } from "../../../../lib/release-identity.mjs";
import { outbound } from "./pinned-https";

export interface Release {
  version: string;
  tag: string;
  releaseDate: string;
  notes: string;
  highlights: string[];
  releaseUrl: string;
  security: boolean;
}
export type ReleaseCheckCode = "GITHUB_RATE_LIMITED" | "GITHUB_UPSTREAM_ERROR" | "GITHUB_CHANNEL_UNVERIFIED" | "GITHUB_RELEASE_INVALID" | "GITHUB_RELEASE_WITHDRAWN";

export const CHECK_MESSAGES = {
  unreachable: "Could not reach GitHub to check for updates. Update status is unknown.",
  channel: "The official release channel could not be confirmed. Update status is unknown.",
  invalid: "The release published on GitHub is incomplete or not valid. Update status is unknown.",
  withdrawn: "A release seen earlier is no longer offered. Update status is unknown.",
};

export class ReleaseCheckError extends Error {
  constructor(readonly code: ReleaseCheckCode, message: string, readonly statusCode: 502 | 503 = 502, readonly resetAt: string | null = null) {
    super(message);
    this.name = "ReleaseCheckError";
  }
}

function rateLimit(res: Response) {
  if (res.status !== 429 && !(res.status === 403 && (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after")))) return;
  const number = (name: string) => (/^\d+$/.test(res.headers.get(name)?.trim() ?? "") ? Number(res.headers.get(name)) : null);
  const reset = number("x-ratelimit-reset");
  const wait = number("retry-after");
  const at = reset !== null ? new Date(reset * 1000) : wait !== null ? new Date(Date.now() + wait * 1000) : null;
  const after = at ? ` after ${at.toISOString().slice(11, 16)} UTC` : " later";
  throw new ReleaseCheckError("GITHUB_RATE_LIMITED", `GitHub rate limit reached, try again${after} (or configure optional MONDOIR_GITHUB_TOKEN in .env).`, 503, at?.toISOString() ?? null);
}

async function ask(url: string, fetchImpl: typeof fetch): Promise<Response> {
  const token = process.env["MONDOIR_GITHUB_TOKEN"]?.trim();
  let res: Response;
  try {
    res = await fetchImpl(url, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Mondoir-Collection-Manager", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // The cause can name proxies and addresses; it is not shown.
    throw new ReleaseCheckError("GITHUB_UPSTREAM_ERROR", CHECK_MESSAGES.unreachable);
  }
  rateLimit(res);
  if (res.status >= 500)
    throw new ReleaseCheckError("GITHUB_UPSTREAM_ERROR", `GitHub could not be checked for updates (HTTP ${res.status}).`);
  return res;
}

const object = async (res: Response): Promise<Record<string, unknown> | null> => {
  const value: unknown = await res.json().catch(() => null);
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
};

/** The repository answering under the official name is the official one. */
async function confirmChannel(fetchImpl: typeof fetch) {
  const res = await ask(latestReleaseUrl.slice(0, -"/releases/latest".length), fetchImpl);
  const found = res.status === 200 ? await object(res) : null;
  if (!found || found["id"] !== releaseRepositoryId || found["full_name"] !== releaseRepository || found["private"] !== false)
    throw new ReleaseCheckError("GITHUB_CHANNEL_UNVERIFIED", CHECK_MESSAGES.channel);
}

/** What the host updater will need; a release without it cannot be installed. */
const required = (tag: string) => ["release.json", "release.sig", "SHA256SUMS", "SHA256SUMS.sig", "sbom.cdx.json", `${tag}-release.tar.gz`];

function complete(tag: string, assets: unknown) {
  if (!Array.isArray(assets)) return false;
  return required(tag).every((name) => assets.filter((a: Record<string, unknown>) =>
    a?.["name"] === name && a["state"] === "uploaded" && typeof a["size"] === "number" && a["size"] > 0 &&
    a["browser_download_url"] === `${repositoryUrl}/releases/download/${tag}/${name}`).length === 1);
}

/** What a release description leads with. */
export const highlightsOf = (notes: string) =>
  notes.split(/\r?\n/).map((line) => line.replace(/^[-*]\s+/, "").trim()).filter((line) => line && !line.startsWith("#")).slice(0, 6);
/** Stands in when a release has no description. */
export const emptyNotes = (tag: string) => `Release ${tag} on GitHub.`;

/** The latest stable release, or null when the official repository has none. */
export async function discoverRelease(fetchImpl: typeof fetch = outbound.github): Promise<Release | null> {
  await confirmChannel(fetchImpl);
  const res = await ask(latestReleaseUrl, fetchImpl);
  if (res.status === 404) return null;
  if (res.status !== 200) throw new ReleaseCheckError("GITHUB_UPSTREAM_ERROR", `GitHub could not be checked for updates (HTTP ${res.status}).`);
  const found = await object(res);
  const tag = found?.["tag_name"];
  const published = found?.["published_at"];
  if (!found || typeof tag !== "string" || !/^v(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(tag) ||
      found["draft"] !== false || found["prerelease"] !== false || typeof published !== "string" || !Number.isFinite(Date.parse(published)) || !complete(tag, found["assets"]))
    throw new ReleaseCheckError("GITHUB_RELEASE_INVALID", CHECK_MESSAGES.invalid);
  const body = typeof found["body"] === "string" ? found["body"].trim() : "";
  return {
    version: tag.slice(1),
    tag,
    releaseDate: published.slice(0, 10),
    notes: body || emptyNotes(tag),
    highlights: highlightsOf(body),
    releaseUrl: `${repositoryUrl}/releases/tag/${tag}`,
    security: /\b(security|cve-\d{4}-\d+|vulnerability|critical fix)\b/i.test(body),
  };
}
