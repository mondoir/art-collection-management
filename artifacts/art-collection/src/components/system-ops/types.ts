import { say, serverText } from "../../lib/i18n/phrase.ts";
export interface BackupSettings {
  pendingReplicas: number;
  autoBackupEnabled: boolean;
  scheduleHourUtc: number;
  localRetentionDays: number;
  offsiteEnabled: boolean;
  offsiteProvider: string;
  offsiteEndpoint: string | null;
  offsiteBucket: string | null;
  offsiteRegion: string;
  offsitePrefix: string;
  offsiteRetentionDays: number;
  encryptionEnabled: boolean;
  encryptionKeyHint: string | null;
  updateManifestUrl: string;
  autoCheckUpdates: boolean;
  s3CredentialsConfigured?: boolean;
  encryptionConfigured?: boolean;
  revision: number;
}

export interface BackupStatus {
  latest: { id: number; createdAt: string; byteSize: number } | null;
  /** Made under the settings and keys in force, which can be used now. */
  latestOffsite: { id: number; createdAt: string } | null;
  /** The newest copy ever confirmed. History, whatever is in force now. */
  lastVerifiedOffsite: { id: number; createdAt: string } | null;
  offsiteProblem: string | null;
  /** Names the destination and keys in force now. */
  offsiteIdentity: string;
  pendingCopies: number;
  nextRunAt: string | null;
  lastScheduledAt: string | null;
  lastScheduledIssue: "passphrase" | "space" | "files" | "failed" | null;
  lastOffsiteTestAt: string | null;
  lastOffsiteTestIssue: string | null;
  lastFileCheckAt: string | null;
  freeBytes: number;
  passphraseOnServer: boolean;
  recoveryKey: { source: "server" | "app" | "none"; configured: boolean; problem: string | null; revision: number };
  offsiteTest: "none" | "outdated" | "failed" | "passed" | "unavailable";
  pendingIssue: string | null;
  lastFileCheck: { digest: string; createdAt: string } | null;
  s3CredentialsOnServer: boolean;
}

export interface BackupSnapshot {
  id: number;
  filename: string;
  triggerType: string;
  encrypted: boolean;
  byteSize: number;
  checksumSha256: string;
  appVersion: string;
  recordCountsJson: string;
  replicationState: "local" | "unverified" | "pending" | "verified";
  replicationIssue: string | null;
  replicationDueAt: string | null;
  replicationAttempts: number;
  retentionVerifiedAt: string | null;
  storageTarget: string;
  currentDestination?: boolean;
  createdBy: string;
  createdAt: string;
}

export interface OutdatedDependency {
  name: string;
  current: string;
  latest: string;
  updateType: "major" | "minor" | "patch";
}

export interface RuntimeHealth {
  nodeVersion: string;
  alpineVersion: string | null;
  postgresVersion: string;
  recommendedPostgresMajor?: number;
  dockerVersion: string | null;
  composeVersion: string | null;
  diskFreeGb: number | null;
  outdatedDependencies?: OutdatedDependency[];
  dependenciesCheckedAt?: string | null;
  dependenciesCheckError?: string | null;
  latestManifestDeps?: {
    nodeVersion?: string;
    alpineVersion?: string;
    recommendedPostgresMajor?: number;
    minUpdaterProtocol?: number;
  } | null;
  securityAdvisories?: {
    cvesFixed: string[];
    hasSecurityPatches: boolean;
  } | null;
  dependencyWarnings: string[];
}

export interface UpdateStatus {
  recoveryNonce?: string | null;
  capacity?: {databaseBytes:number;dataBytes:number;requiredBytes:number;availableBytes:number}|null;
  recoveryProgress?: {point:string;state:string;version:string;updatedAt:string}|null;
  currentVersion: string;
  currentReleaseDate: string;
  installationId: string;
  repo?: string;
  repoUrl?: string;
  releaseUrl?: string;
  updateManifestUrl: string;
  autoCheckUpdates: boolean;
  lastCheckedAt: string | null;
  latestVersion: string;
  latestReleaseDate: string;
  latestReleaseNotes: string;
  releasePublished?: boolean;
  updateStatus?: "available" | "current" | "unknown";
  lastVerifiedCheckAt?: string | null;
  lastCheckFailure?: string | null;
  releaseHighlights?: string[];
  updateRecommendation?: {
    level: "up_to_date" | "optional" | "recommended" | "security" | "major";
    label: string;
    guidance: string;
  };
  updateAvailable: boolean;
  eligibleForUpdate: boolean;
  releaseImportance?: string;
  updateCategory?: string;
  notifyCustomers?: boolean;
  shouldNotifyBanner?: boolean;
  updatePending?: boolean;
  updateApplying?: boolean;
  manualRecoveryLocked?: boolean;
  activeRequestId?: string | null;
  pendingTrigger?: { targetVersion?: string; requestedAt?: string; requestId?: string } | null;
  hostUpdaterActive?: boolean;
  hostUpdaterProtocolVersion?: number | null;
  hostUpdaterSupported?: boolean;
  hostUpdaterInboxReady?: boolean;
  lastUpdaterResult?: { state?: string; targetVersion?: string; message?: string; updatedAt?: string } | null;
  runtimeHealth?: RuntimeHealth;
}

export interface VerifiedArchive {
  valid: true;
  verification: "integrity";
  sameInstallation: boolean;
  scheduleHourUtc: number | null;
  createdAt: string;
  appVersion: string;
  installationId: string;
  counts: Record<string, number>;
}

export const SYSTEM_OPS_API = `${import.meta.env.BASE_URL}api`.replace(/\/\/api$/, "/api");

/** A request with the session and its protection against forged requests. */
export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const csrfMatch = typeof document !== "undefined" ? document.cookie.match(/(?:^|;\s*)mcm_csrf=([^;]+)/) : null;
  const csrf = csrfMatch?.[1] ? decodeURIComponent(csrfMatch[1]) : "";
  return fetch(`${SYSTEM_OPS_API}${path}`, {
    credentials: "include",
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      ...(init?.headers ?? {}),
    },
  });
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(serverText((data as { error?: string }).error ?? "") || say("Request failed ({status})", { status: res.status })), { status: res.status, code: (data as { code?: string }).code });
  return data as T;
}
