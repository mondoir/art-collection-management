import {outbound} from "./pinned-https";
import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { APP_VERSION } from "./version";
const SEMVER_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-[A-Za-z0-9.-]+)?$/;
const CORE_PACKAGES_TO_AUDIT = [
  "express",
  "drizzle-orm",
  "pg",
  "zod",
  "helmet",
  "pino",
  "react",
  "vite",
  "typescript",
];

export interface OutdatedDependencyItem {
  name: string;
  current: string;
  latest: string;
  updateType: "major" | "minor" | "patch";
}

let cachedOutdatedDeps: { checkedAt: string; items: OutdatedDependencyItem[]; error: string | null } | null = null;

function parseSemver(v: string): [number, number, number] | null {
  const m = v.trim().match(SEMVER_PATTERN);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return a.localeCompare(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

function classifySemverDiff(current: string, latest: string): "major" | "minor" | "patch" | null {
  const pc = parseSemver(current);
  const pl = parseSemver(latest);
  if (!pc || !pl) return null;
  if (pl[0] > pc[0]) return "major";
  if (pl[0] === pc[0] && pl[1] > pc[1]) return "minor";
  if (pl[0] === pc[0] && pl[1] === pc[1] && pl[2] > pc[2]) return "patch";
  return null;
}

function readInstalledPackageVersions(): Map<string, string> {
  const found = new Map<string, string>();
  const candidates = [
    path.resolve(process.cwd(), "package.json"),
    path.resolve(process.cwd(), "../../package.json"),
    path.resolve(process.cwd(), "../art-collection/package.json"),
    path.resolve(process.cwd(), "artifacts/api-server/package.json"),
    path.resolve(process.cwd(), "artifacts/art-collection/package.json"),
  ];
  for (const pkgPath of candidates) {
    if (!fs.existsSync(pkgPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const all = { ...(parsed.devDependencies ?? {}), ...(parsed.dependencies ?? {}) };
      for (const name of CORE_PACKAGES_TO_AUDIT) {
        const raw = all[name];
        if (!raw || found.has(name)) continue;
        const cleaned = raw.replace(/^[\^~>=<\s]+/, "");
        if (parseSemver(cleaned)) found.set(name, cleaned);
      }
    } catch {
      // Ignore unreadable package.json
    }
  }
  return found;
}

export async function checkOutdatedDependencies(): Promise<{
  checkedAt: string;
  items: OutdatedDependencyItem[];
  error: string | null;
}> {
  const installed = readInstalledPackageVersions();
  const items: OutdatedDependencyItem[] = [];
  let failedCount = 0;

  await Promise.all(
    Array.from(installed.entries()).map(async ([name, current]) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await outbound.diagnostics(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`, {
          headers: { Accept: "application/json", "User-Agent": `Mondoir-CM/${APP_VERSION}` },
          signal: controller.signal,
        });
        if (!res.ok) {
          failedCount++;
          return;
        }
        const data = (await res.json()) as { version?: string };
        if (typeof data.version !== "string") return;
        const diff = classifySemverDiff(current, data.version);
        if (diff) {
          items.push({ name, current, latest: data.version, updateType: diff });
        }
      } catch {
        failedCount++;
      } finally {
        clearTimeout(timer);
      }
    }),
  );

  items.sort((a, b) => {
    const rank = { major: 0, minor: 1, patch: 2 };
    return rank[a.updateType] - rank[b.updateType] || a.name.localeCompare(b.name);
  });

  const result = {
    checkedAt: new Date().toISOString(),
    items,
    error: failedCount === installed.size && installed.size > 0 ? "Could not reach registry.npmjs.org (offline or blocked)." : null,
  };
  cachedOutdatedDeps = result;
  return result;
}

export async function collectRuntimeHealth(hostTelemetry: {
  dockerVersion: string | null;
  composeVersion: string | null;
  diskFreeGb: number | null;
}) {
  const nodeVersion = process.version.replace(/^v/, "");
  const nodeMajor = Number(nodeVersion.split(".")[0] || 0);
  let postgresVersion = "unknown";
  let postgresMajor = 0;
  try {
    const res = await db.execute(sql`SELECT current_setting('server_version') AS ver`);
    const row = (res as unknown as { rows?: Array<{ ver?: string }> }).rows?.[0];
    if (row?.ver) {
      postgresVersion = row.ver.split(" ")[0];
      postgresMajor = Number(postgresVersion.split(".")[0] || 0);
    }
  } catch {
    postgresVersion = "unknown";
  }

  let alpineVersion: string | null = null;
  try {
    if (fs.existsSync("/etc/alpine-release")) {
      alpineVersion = fs.readFileSync("/etc/alpine-release", "utf8").trim();
    }
  } catch {
    alpineVersion = null;
  }

  const dependencyWarnings: string[] = [];
  if (nodeMajor > 0 && nodeMajor < 22) {
    dependencyWarnings.push(`Node.js ${nodeVersion} is older than the recommended Node.js 22 LTS runtime.`);
  }
  if (postgresMajor > 0 && postgresMajor < 16) {
    dependencyWarnings.push(`PostgreSQL ${postgresVersion} is older than the recommended PostgreSQL 16.`);
  }
  if (hostTelemetry.diskFreeGb !== null && hostTelemetry.diskFreeGb < 2) {
    dependencyWarnings.push(`Low disk space on host (${hostTelemetry.diskFreeGb} GB free). Free at least 2 GB before upgrading.`);
  }
  if (cachedOutdatedDeps?.items.length) {
    const majorCount = cachedOutdatedDeps.items.filter((d) => d.updateType === "major").length;
    dependencyWarnings.push(
      `${cachedOutdatedDeps.items.length} tracked package${cachedOutdatedDeps.items.length === 1 ? "" : "s"} have newer releases available${majorCount > 0 ? ` (${majorCount} major)` : ""}.`,
    );
  }

  return {
    nodeVersion,
    postgresVersion,
    alpineVersion,
    dockerVersion: hostTelemetry.dockerVersion,
    composeVersion: hostTelemetry.composeVersion,
    diskFreeGb: hostTelemetry.diskFreeGb,
    outdatedDependencies: cachedOutdatedDeps?.items ?? [],
    dependenciesCheckedAt: cachedOutdatedDeps?.checkedAt ?? null,
    dependenciesCheckError: cachedOutdatedDeps?.error ?? null,
    dependencyWarnings,
  };
}

export function buildRecommendation(current: string, latest: string, isSecurity: boolean) {
  const diff = classifySemverDiff(current, latest);
  if (!diff) {
    return {
      level: "up_to_date" as const,
      label: "Up to date",
      guidance: "This installation is running the latest release from the repository.",
    };
  }
  if (isSecurity) {
    return {
      level: "security" as const,
      label: "Security update",
      guidance: "This release includes security fixes. Ask your host operator to review it.",
    };
  }
  if (diff === "major") {
    return {
      level: "major" as const,
      label: "Major release",
      guidance: "Review release notes before upgrading. A pre-upgrade backup snapshot is taken automatically.",
    };
  }
  if (diff === "minor") {
    return {
      level: "recommended" as const,
      label: "Recommended update",
      guidance: "Includes new features and improvements. Unattended installation is disabled.",
    };
  }
  return {
    level: "optional" as const,
    label: "Maintenance update",
    guidance: "Includes bug fixes and dependency maintenance updates.",
  };
}
