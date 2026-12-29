import { sha256 } from "./sha256";
import { ROLE_PERMISSIONS } from "../../../../lib/role-permissions.mjs";
import { loadStore, saveStore } from "./demo-store";
export { resetDemoStore } from "./demo-store";
import type { DemoStore } from "./demo-data";
import { activeCurrency } from "../../../../lib/currency-catalogue.mjs";
import { latestReleaseUrl, releaseRepository, repositoryUrl } from "../../../../lib/release-identity.mjs";
import { computeDashboard, SHOWS } from "./demo-dashboard";
import { groupDecimalByCurrency } from "./format";

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function getInstanceInfo(store: DemoStore) {
  return {
    appVersion: typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "",
    edition: "Self-Hosted (Elastic License 2.0)",
    organizationName: String(store.settings.organizationName || "Example Cultural Foundation"),
    serverMode: "self_hosted",
  };
}

function getCurrentOperator(store: DemoStore) {
  const user = store.users[0]!;
  return {
    user,
    permissions: { ...ROLE_PERMISSIONS.super_admin },
  };
}

async function handleDemoRequest(path: string, method: string, init?: RequestInit): Promise<Response> {
  const store = loadStore();
  let body: Record<string, unknown> = {};
  if (init?.body && typeof init.body === "string") {
    try {
      body = JSON.parse(init.body) as Record<string, unknown>;
    } catch {
      body = {};
    }
  }

  for (const key of ["currencyCode", "valuationCurrency", "currency"]) {
    if (!Object.hasOwn(body, key)) continue;
    const code = activeCurrency(body[key]);
    if (!code) return jsonRes({error: "Unsupported currency"}, 400);
    body[key] = code;
  }
  // Auth routes
  if (path === "/auth/setup-status") {
    return jsonRes({
      needsBootstrap: false,
      authenticated: true,
      defaultLanguage: String(store.settings.language || "en"),
    });
  }
  // The sandbox represents a fictional operator, never an installed session.
  if (path === "/auth/me" && method === "GET") return jsonRes(getCurrentOperator(store));

  // Core metadata & settings
  const demoVersion = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "";
  if (method === "GET" && path === "/healthz") {
    return jsonRes({ status: "ok", version: demoVersion, sandbox: true });
  }
  if (method === "GET" && path === "/instance-info") return jsonRes(getInstanceInfo(store));
  if (path === "/settings") {
    if (method === "PATCH" || method === "PUT") {
      const nextCode = typeof body.currencyCode === "string" ? body.currencyCode.trim().toUpperCase() : undefined;
      const nextSym = typeof body.currencySymbol === "string" ? body.currencySymbol.trim() : undefined;
      const curCode = String(store.settings.currencyCode || "USD").toUpperCase();
      const curSym = String(store.settings.currencySymbol || "$");
      if ((nextCode && nextCode !== curCode) || (nextSym && nextSym !== curSym)) {
        return jsonRes(
          {
            error: `Base financial currency is locked to ${curCode} while collection records or valuations exist.`,
            code: "CURRENCY_LOCKED",
          },
          409,
        );
      }
      store.settings = { ...store.settings, ...body, updatedAt: new Date().toISOString() };
      saveStore(store);
      return jsonRes({ ...store.settings, currencyLocked: true });
    }
    if (method === "GET") return jsonRes({ ...store.settings, currencyLocked: true });
  }
  if (path === "/settings/translations" && method === "GET") {
    const ov = (store.settings as { translationOverrides?: Record<string, Record<string, string>> }).translationOverrides ?? {};
    return jsonRes({ translationOverrides: ov });
  }
  if (path === "/settings/translations/custom-languages" && method === "POST") {
    const cur = ((store.settings as { translationOverrides?: Record<string, Record<string, string>> }).translationOverrides ?? {});
    const code = String(body.code || "").trim().toLowerCase();
    const label = String(body.label || "").trim();
    const nativeLabel = String(body.nativeLabel || label).trim();
    const dir = body.dir === "rtl" ? "rtl" : "ltr";
    if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(code) || !label) {
      return jsonRes({ error: "Invalid custom language metadata", code: "VALIDATION_ERROR" }, 400);
    }
    const meta = { ...(cur["__custom_languages__"] ?? {}) };
    if (meta[code] && body.replaceExisting !== true) {
      return jsonRes({ error: `Custom language "${code}" already exists.`, code: "DUPLICATE_LANGUAGE" }, 409);
    }
    meta[code] = JSON.stringify({ code, label, nativeLabel, dir });
    const next = {
      ...cur,
      __custom_languages__: meta,
      [code]: (body.strings && typeof body.strings === "object") ? (body.strings as Record<string, string>) : {},
    };
    (store.settings as { translationOverrides?: Record<string, Record<string, string>> }).translationOverrides = next;
    saveStore(store);
    return jsonRes({ language: { code, label, nativeLabel, dir }, translationOverrides: next, updatedAt: new Date().toISOString() }, 201);
  }
  const delCustomMatch = path.match(/^\/settings\/translations\/custom-languages\/([a-z0-9-]+)$/i);
  if (delCustomMatch && method === "DELETE") {
    const langCode = delCustomMatch[1]!.toLowerCase();
    const cur = ((store.settings as { translationOverrides?: Record<string, Record<string, string>> }).translationOverrides ?? {});
    const next = { ...cur };
    const meta = { ...(next["__custom_languages__"] ?? {}) };
    delete meta[langCode];
    if (Object.keys(meta).length > 0) next["__custom_languages__"] = meta;
    else delete next["__custom_languages__"];
    delete next[langCode];
    (store.settings as { translationOverrides?: Record<string, Record<string, string>> }).translationOverrides = next;
    saveStore(store);
    return jsonRes({ deleted: langCode, resetActiveLang: store.settings.language === langCode, translationOverrides: next, updatedAt: new Date().toISOString() });
  }
  const transMatch = path.match(/^\/settings\/translations\/([a-z]{2,3}(?:-[a-z0-9]{2,8})?)$/i);
  if (transMatch && (method === "PUT" || method === "DELETE")) {
    const langCode = transMatch[1]!.toLowerCase();
    const cur = ((store.settings as { translationOverrides?: Record<string, Record<string, string>> }).translationOverrides ?? {});
    const next = { ...cur };
    if (method === "DELETE") {
      delete next[langCode];
    } else {
      const ov = (body.overrides && typeof body.overrides === "object") ? (body.overrides as Record<string, string>) : {};
      if (Object.keys(ov).length > 0) next[langCode] = ov;
      else delete next[langCode];
    }
    (store.settings as { translationOverrides?: Record<string, Record<string, string>> }).translationOverrides = next;
    saveStore(store);
    return jsonRes({ lang: langCode, overrides: next[langCode] ?? {}, translationOverrides: next, updatedAt: new Date().toISOString() });
  }
  if (method === "GET" && path === "/dashboard/summary") return jsonRes(computeDashboard(store));

  // Artworks
  if (method === "GET" && path === "/artworks/next-accession") {
    return jsonRes({ nextAccessionNumber: `2026.${store.artworks.length + 1}` });
  }
  if (path === "/artworks") {
    if (method === "POST") {
      if (!activeCurrency(store.settings.currencyCode)) return jsonRes({error: "Invalid organisation currency"}, 409);
      const id = Math.max(0, ...store.artworks.map((a) => Number(a.id) || 0)) + 1;
      const created = {
        id,
        accessionNumber: String(body.accessionNumber || `2026.${id}`),
        title: String(body.title || "Untitled Work"),
        artistMaker: String(body.artistMaker || "Unknown Artist"),
        creationDate: String(body.creationDate || "2026"),
        classification: String(body.classification || "painting"),
        medium: String(body.medium || "Mixed media"),
        dimensions: String(body.dimensions || "100 x 100 cm"),
        status: String(body.status || "in_storage"),
        conditionGrade: String(body.conditionGrade || "excellent"),
        currentLocationId: Number(body.currentLocationId) || 2,
        currentLocationName: "Vault B - Climate Bay 02",
        valuationAed: body.valuationAed != null && String(body.valuationAed).trim() !== "" ? String(body.valuationAed) : "0",
        valuationCurrency: body.valuationCurrency ?? store.settings.currencyCode,
        provenance: String(body.provenance || ""),
        publishedPublic: Boolean(body.publishedPublic),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        ...body,
      };
      store.artworks.unshift(created);
      saveStore(store);
      return jsonRes(created, 201);
    }
    if (method === "GET") return jsonRes(store.artworks);
  }
  const artMatch = path.match(/^\/artworks\/(\d+)$/);
  if (artMatch && (method === "GET" || method === "PATCH" || method === "PUT")) {
    const id = Number(artMatch[1]);
    const idx = store.artworks.findIndex((a) => Number(a.id) === id);
    if (idx === -1) return jsonRes({ error: "Not found" }, 404);
    if (method === "PATCH" || method === "PUT") {
      store.artworks[idx] = { ...store.artworks[idx], ...body, updatedAt: new Date().toISOString() };
      saveStore(store);
    }
    const art = store.artworks[idx]!;
    return jsonRes({
      ...art,
      movements: store.movements.filter((m) => Number(m.artworkId) === id),
      conditionReports: store.conditionReports.filter((c) => Number(c.artworkId) === id),
      loans: store.loans.filter((l) => Number(l.artworkId) === id),
      valuations: store.valuations.filter((v) => Number(v.artworkId) === id),
      media: [],
      documents: [],
    });
  }

  // Collections & registers (strictly method-matched so unhandled writes return 501)
  if (path === "/locations") {
    if (method === "POST") {
      const created = { id: store.locations.length + 1, objectCount: 0, ...body };
      store.locations.push(created);
      saveStore(store);
      return jsonRes(created, 201);
    }
    if (method === "GET") return jsonRes(store.locations);
  }
  if (method === "GET" && path === "/movements") return jsonRes(store.movements);
  if (method === "GET" && path === "/entry-exits/next-reference") return jsonRes({ nextReference: `EE-2026-00${store.entryExits.length + 22}` });
  if (method === "GET" && path === "/entry-exits") return jsonRes(store.entryExits);
  if (method === "GET" && path === "/condition-reports") return jsonRes(store.conditionReports);
  if (method === "GET" && path === "/loans") return jsonRes(store.loans);
  if (method === "GET" && path === "/valuations") return jsonRes(store.valuations);
  if (method === "GET" && path === "/valuations/totals") {
    const totals = new Map<string, { valuationType: string; currency: string; total: string }>();
    for (const type of new Set(store.valuations.map((v) => String(v.valuationType))))
      for (const g of groupDecimalByCurrency(
        store.valuations.filter((v) => v.valuationType === type),
        (v) => v.amountAed as string,
        (v) => v.currency as string,
      ))
        totals.set(`${type}:${g.currency}`, { valuationType: type, ...g });
    return jsonRes([...totals.values()]);
  }
  if (method === "GET" && path === "/audit-logs") return jsonRes(store.auditLogs);
  if (method === "GET" && path === "/users") return jsonRes(store.users);
  if (method === "GET" && path === "/api-keys") return jsonRes(store.apiKeys);
  if (method === "GET" && path === "/acquisitions") return jsonRes(store.acquisitions);
  if (method === "GET" && path === "/location-audits") return jsonRes(store.locationAudits);
  if (method === "GET" && path === "/documentation-plans") return jsonRes(store.documentationPlans);
  if (method === "GET" && path === "/incidents") return jsonRes(store.incidents);
  if (method === "GET" && path === "/checklists/progress") return jsonRes([]);
  const intake = method === "GET" ? /^\/intake\/items\/(\d+)$/.exec(path) : null;
  if (intake) {
    const work = store.artworks.find((a) => a.id === Number(intake[1]));
    if (!work) return jsonRes({ error: "Object not found." }, 404);
    return jsonRes({
      item: { id: work.id, title: work.title, number: work.accessionNumber, accessionNumber: work.accessionNumber, location: null },
      entry: null, acquisition: null, condition: null, movement: null, hasImage: Boolean(work.imageUrl), valuation: null, valuationRestricted: false, earlierTicks: [],
    });
  }
  if (method === "GET" && path === "/reports/register") {
    return jsonRes({
      generatedAt: new Date().toISOString(),
      organizationName: store.settings.organizationName,
      totalCount: store.artworks.length,
      items: store.artworks,
    });
  }
  if (method === "GET" && path === "/reports/loans") {
    return jsonRes({ generatedAt: new Date().toISOString(), totalCount: store.loans.length, items: store.loans });
  }
  if (method === "GET" && path === "/reports/audit-logs") {
    return jsonRes({ generatedAt: new Date().toISOString(), totalCount: store.auditLogs.length, items: store.auditLogs });
  }
  if (method === "GET" && path === "/system/export") return jsonRes({error:"Collection exports are unavailable in the demo."},403);
  if (method === "GET" && path === "/v1/public/manifest") {
    return jsonRes({
      institution: store.settings.organizationName,
      publishedCount: store.artworks.filter((a) => Boolean(a.publishedPublic)).length,
      generatedAt: new Date().toISOString(),
      formats: ["json", "jsonld", "dublin-core-xml"],
    });
  }
  if (method === "GET" && path === "/v1/public/artworks") {
    const pub = store.artworks
      .filter((a) => Boolean(a.publishedPublic))
      .map(({ valuationAed: _v, currentLocationId: _l, currentLocationName: _ln, ...safe }) => safe);
    return jsonRes({
      "@context": "https://schema.org",
      "@type": "Collection",
      name: store.settings.organizationName,
      count: pub.length,
      items: pub,
    });
  }
  if (method === "GET" && path === "/system/backups/status") {
    return jsonRes({
      latest: null, latestOffsite: null, lastVerifiedOffsite: null, offsiteProblem: null, offsiteIdentity: "", pendingCopies: 0, nextRunAt: null, lastScheduledAt: null, lastScheduledIssue: null,
      lastOffsiteTestAt: null, lastOffsiteTestIssue: null, lastFileCheckAt: null, freeBytes: 0, passphraseOnServer: false, s3CredentialsOnServer: false, recoveryKey: { source: "none", configured: false, problem: null, revision: 0 }, offsiteTest: "none", pendingIssue: null, lastFileCheck: null,
    });
  }
  if (method === "GET" && (path === "/system/backups/settings" || path === "/system/backups/health")) {
    const backupHealth = {
      level: "warning" as const,
      score: 65,
      headline: "Local-only backup risk detected",
      summary: "Backups exist only on this machine. Add off-site encrypted cloud storage or download periodic copies to an external drive.",
      encryptionConfigured: false,
      offsiteActive: false,
      daysSinceLastBackup: 0,
      totalSnapshots: 1,
      recommendations: [
        {
          id: "local-only-risk",
          severity: "warning" as const,
          title: "Backups are stored only on this computer/server",
          detail: "Connect an off-site encrypted bucket (Cloudflare R2, Backblaze B2, or AWS S3) or copy encrypted archives monthly to an external SSD.",
          actionType: "setup_offsite" as const,
        },
        {
          id: "encryption-passphrase-missing",
          severity: "info" as const,
          title: "Add an AES-256-GCM backup encryption passphrase",
          detail: "Set up a recovery key under Backups so every backup archive is encrypted before touching disk or leaving your computer.",
          actionType: "set_passphrase" as const,
        },
      ],
    };
    if (path === "/system/backups/health") return jsonRes(backupHealth);
    return jsonRes({
      autoBackupEnabled: true,
      scheduleHourUtc: 2,
      localRetentionDays: 30,
      offsiteEnabled: false,
      offsiteProvider: "r2",
      offsiteEndpoint: null,
      offsiteBucket: null,
      offsiteRegion: "auto",
      offsitePrefix: "mondoir-backups/",
      revision: 1,
      offsiteRetentionDays: 90,
      encryptionEnabled: true,
      encryptionKeyHint: null,
      updateManifestUrl: latestReleaseUrl,
      autoCheckUpdates: true,
      s3CredentialsConfigured: false,
      encryptionConfigured: false,
      backupHealth,
    });
  }
  if (method === "GET" && path === "/system/backups") {
    return jsonRes([
      {
        id: 1, filename: "sample-2026-12-19.mondoir-backup.enc", triggerType: "manual", encrypted: true, byteSize: 248320,
        checksumSha256: "0".repeat(64), appVersion: demoVersion, recordCountsJson: "{}", replicationState: "local", replicationIssue: null,
        replicationDueAt: null, replicationAttempts: 0, retentionVerifiedAt: null, storageTarget: "local", createdBy: "Demo", createdAt: new Date().toISOString(),
      },
    ]);
  }
  if (method === "GET" && path === "/system/updates/status") {
    return jsonRes({
      repo: releaseRepository, repoUrl: repositoryUrl,
      releaseUrl: `${repositoryUrl}/releases`, updateManifestUrl: latestReleaseUrl,
      currentVersion: demoVersion, latestVersion: demoVersion,
      updateAvailable: false, eligibleForUpdate: false, lastCheckedAt: null, updateStatus: "unknown",
      latestReleaseNotes: "Live release checks are unavailable in the browser demo.",
      releaseHighlights: [],
    });
  }

  // R11-08: Never return fake 200 success for unimplemented sandbox mutations
  if (method === "GET") return jsonRes([]);
  return jsonRes(
    {
      error: "This server operation is not available in the browser-only sandbox demo. Deploy on-premise to exercise full persistence and host controls.",
      code: "DEMO_SANDBOX_READONLY",
    },
    501,
  );
}

const PAGED = new Set([
  "/artworks", "/loans", "/audit-logs", "/movements", "/entry-exits", "/condition-reports", "/valuations",
  "/acquisitions", "/location-audits", "/documentation-plans", "/incidents", "/checklists/progress",
  "/reports/register", "/reports/loans", "/reports/audit-logs",
]);
export function installDemoApiInterceptor(): void {
  if (typeof window === "undefined") return;
  const origFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const urlObj = new URL(rawUrl, window.location.href);
    if (urlObj.origin !== window.location.origin) {
      return jsonRes({ error: "External requests are disabled in the demo." }, 403);
    }
    const apiIdx = urlObj.pathname.indexOf("/api/");
    if (apiIdx === -1) {
      const verb = init?.method ?? (input instanceof Request ? input.method : "GET");
      if (verb !== "GET" || !urlObj.pathname.startsWith(import.meta.env.BASE_URL)) {
        return jsonRes({ error: "Only demo assets are available." }, 403);
      }
      return origFetch(input, { ...init, redirect: "error", credentials: "omit" });
    }

    const apiPath = urlObj.pathname.slice(apiIdx + 4); // strip "/api" -> starts with "/"
    const method = (init?.method || (typeof input !== "string" && !(input instanceof URL) ? input.method : "GET") || "GET").toUpperCase();
    const complete = method === "GET" && /^\/reports\/([a-z-]+)\/complete$/.exec(apiPath)?.[1];
    const source = complete ? `/${complete === "register" ? "artworks" : complete}` : apiPath;
    const response = await handleDemoRequest(source, method, init);
    if (method !== "GET" || !response.ok) return response;
    const body: unknown = await response.clone().json();
    // The registers of the demonstration page as the server does.
    const list = Array.isArray(body) ? body : (body as { items?: unknown }).items;
    if (!PAGED.has(source) || !Array.isArray(list)) return response;
    const params = urlObj.searchParams;
    const rows = (list as Record<string, unknown>[]).filter((row) => Array.from(params).every(([k, v]) => {
      if (k === "offset" || k === "limit" || k === "scope") return true;
      if (k === "search") return Object.values(row).join(" ").toLowerCase().includes(v.toLowerCase());
      if (k === "show") return SHOWS[v]?.(row) ?? false;
      if (k === "view" && v === "overdue") return ["active", "overdue"].includes(String(row.status)) && String(row.endDate) < new Date().toISOString().slice(0, 10);
      if (k === "view") return v === "due" ? row.isDue === true : Boolean(row.treatmentRecommended) && row.treatmentStatus !== "completed";
      return String(row[k === "locationId" ? "currentLocationId" : k]) === v;
    }));
    if (complete) {
      const line = (value: unknown) => JSON.stringify(value) + "\n";
      const records = rows.map(line).join("");
      const hash = sha256();
      hash.update(new TextEncoder().encode(records));
      return new Response(
        line({
          schema: "mondoir-report-v1",
          report: complete,
          scope: params.get("scope") ?? undefined,
          generatedAt: new Date().toISOString(),
          totalCount: rows.length,
        }) + records + line({ complete: true, count: rows.length, sha256: hash.hex() }),
        { headers: { "Content-Type": "application/x-ndjson" } },
      );
    }
    const offset = Number(params.get("offset"));
    const items = rows.slice(offset, offset + Number(params.get("limit") ?? 100));
    const page = jsonRes(Array.isArray(body) ? items : { ...(body as object), totalCount: rows.length, items });
    page.headers.set("X-Total-Count", String(rows.length));
    page.headers.set("X-Published-Count", String(rows.filter((r) => r.isPublished).length));
    return page;
  };
}
