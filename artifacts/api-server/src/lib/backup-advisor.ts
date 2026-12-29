export interface BackupRecommendation {
  id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  actionType: "run_backup" | "setup_offsite" | "enable_schedule" | "set_passphrase" | "download_copy" | "verify_restore";
}

export interface BackupHealthReport {
  level: "critical" | "warning" | "protected";
  score: number;
  headline: string;
  summary: string;
  encryptionConfigured: boolean;
  offsiteActive: boolean;
  daysSinceLastBackup: number | null;
  totalSnapshots: number;
  recommendations: BackupRecommendation[];
}

export function evaluateBackupHealth(input: {
  autoBackupEnabled: boolean;
  scheduleFrequency?: "daily" | "weekly" | "manual";
  offsiteEnabled: boolean;
  offsiteEndpoint: string | null;
  defaultS3Endpoint?: boolean;
  offsiteBucket: string | null;
  s3CredentialsConfigured: boolean;
  encryptionConfigured: boolean;
  lastSnapshotAt: Date | string | null;
  lastSnapshotOffsiteSynced: boolean;
  totalSnapshots: number;
}): BackupHealthReport {
  const recommendations: BackupRecommendation[] = [];
  let score = 100;

  const nowMs = Date.now();
  const lastMs = input.lastSnapshotAt ? new Date(input.lastSnapshotAt).getTime() : null;
  const futureSkewMs = lastMs !== null && !Number.isNaN(lastMs) ? lastMs - nowMs : 0;
  const isFutureTimestamp = futureSkewMs > 5 * 60_000;
  const hoursSinceLastBackup =
    lastMs !== null && !Number.isNaN(lastMs) && !isFutureTimestamp
      ? Math.max(0, (nowMs - lastMs) / 3_600_000)
      : null;
  const daysSinceLastBackup =
    hoursSinceLastBackup !== null ? Math.floor(hoursSinceLastBackup / 24) : null;

  const offsiteActive = Boolean(
    input.offsiteEnabled &&
      (input.defaultS3Endpoint || input.offsiteEndpoint) &&
      input.offsiteBucket &&
      input.s3CredentialsConfigured,
  );

  // R15-04: Schedule-aware staleness threshold (36h for daily schedule, 8 days for weekly/manual)
  const effectiveSchedule = input.scheduleFrequency ?? (input.autoBackupEnabled ? "daily" : "manual");
  const maxAllowedHours = effectiveSchedule === "daily" ? 36 : 8 * 24;

  if (input.totalSnapshots === 0 || (lastMs === null || Number.isNaN(lastMs))) {
    score -= 45;
    recommendations.push({
      id: "no-backup-yet",
      severity: "critical",
      title: "No backup archive has been created yet",
      detail:
        "Create your first full snapshot now so your catalogue, valuations, media, and audit trail can be restored if hardware fails.",
      actionType: "run_backup",
    });
  } else if (isFutureTimestamp) {
    score -= 25;
    recommendations.push({
      id: "clock-skew-future-snapshot",
      severity: "warning",
      title: "Latest snapshot timestamp is in the future (clock skew detected)",
      detail:
        "The most recent recorded backup timestamp is ahead of the server clock. Verify host NTP/UTC time synchronization and run a fresh snapshot.",
      actionType: "run_backup",
    });
  } else if (hoursSinceLastBackup !== null && hoursSinceLastBackup > maxAllowedHours) {
    score -= 25;
    const ageLabel =
      daysSinceLastBackup !== null && daysSinceLastBackup >= 1
        ? `${daysSinceLastBackup} day${daysSinceLastBackup === 1 ? "" : "s"}`
        : `${Math.round(hoursSinceLastBackup)} hours`;
    recommendations.push({
      id: "stale-backup",
      severity: "warning",
      title: `Last backup is ${ageLabel} old (exceeds ${effectiveSchedule} schedule target)`,
      detail:
        "Run a fresh snapshot and confirm the automatic backup scheduler is running so recent acquisitions and condition reports are captured.",
      actionType: "run_backup",
    });
  }

  if (!input.autoBackupEnabled) {
    score -= 15;
    recommendations.push({
      id: "schedule-disabled",
      severity: "warning",
      title: "Daily automatic backup schedule is turned off",
      detail:
        "Enable the built-in daily local scheduler so snapshots run automatically every night without manual reminders.",
      actionType: "enable_schedule",
    });
  }

  if (!offsiteActive) {
    score -= 25;
    recommendations.push({
      id: "local-only-risk",
      severity: "warning",
      title: "Backups are stored only on this computer/server",
      detail:
        "If this hard drive fails, is stolen, or suffers fire or water damage, local backups will be lost too. Connect an off-site encrypted bucket (Cloudflare R2, Backblaze B2, or AWS S3) or copy encrypted archives monthly to an external SSD.",
      actionType: "setup_offsite",
    });
  } else if (!input.lastSnapshotOffsiteSynced && input.totalSnapshots > 0) {
    score -= 10;
    recommendations.push({
      id: "offsite-not-synced",
      severity: "warning",
      title: "Remote backup confirmation is incomplete",
      detail:
        "Check pending copies, the provider lifecycle and versioning. Pending copies retry automatically. Create an encrypted snapshot if none has been sent.",
      actionType: "run_backup",
    });
  }

  if (!input.encryptionConfigured) {
    score -= 20;
    recommendations.push({
      id: "encryption-passphrase-missing",
      severity: "warning",
      title: "AES-256-GCM backup encryption passphrase is not configured",
      detail:
        "Set up the recovery key under Backups so new local and off-site backup archives can be encrypted.",
      actionType: "set_passphrase",
    });
  }

  // R17-05: Metadata-only snapshot status is not proof of decryptable recovery; always surface restore-drill guidance
  if (input.totalSnapshots > 0) {
    recommendations.push({
      id: "restore-drill-required",
      severity: "info",
      title: "Verify decryptable recovery with an isolated restore drill",
      detail:
        "Snapshot metadata confirms recent archive creation, not end-to-end decryptability. Periodically run Verify and Restore Backup on an isolated staging host and reconcile artwork, media, PDF, and audit counts.",
      actionType: "verify_restore",
    });
  }

  score = Math.max(0, Math.min(100, score));

  let level: BackupHealthReport["level"] = "protected";
  let headline = "Configured with automated off-site encrypted backups";
  let summary =
    "Schedule, encryption passphrase, and off-site replication target are configured with a recent snapshot. Run periodic restore drills on an isolated host to validate end-to-end recovery.";

  if (recommendations.some((r) => r.severity === "critical")) {
    level = "critical";
    headline = "Action needed: no backup exists yet";
    summary = "Your collection is currently unprotected against hard drive failure or accidental loss. Run your first backup now.";
  } else if (!offsiteActive || !input.encryptionConfigured || recommendations.some((r) => r.severity === "warning")) {
    level = "warning";
    headline = !offsiteActive
      ? "Local-only backup risk detected"
      : !input.encryptionConfigured
        ? "Backup encryption passphrase not configured"
        : "Backup protection needs attention";
    summary = !offsiteActive
      ? "Backups exist only on this machine. Add off-site encrypted cloud storage or download periodic copies to an external drive."
      : !input.encryptionConfigured
        ? "No recovery key is set up. New off-site uploads are blocked until one is."
        : "Review the recommendations below to keep your collection recovery plan current.";
  }

  return {
    level,
    score,
    headline,
    summary,
    encryptionConfigured: input.encryptionConfigured,
    offsiteActive,
    daysSinceLastBackup,
    totalSnapshots: input.totalSnapshots,
    recommendations,
  };
}
