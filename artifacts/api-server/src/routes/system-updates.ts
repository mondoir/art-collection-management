import { readUpdaterState, requestStage, cancelStage } from "../lib/updater-channel";
export { readUpdaterState, evaluateUpdaterHeartbeat } from "../lib/updater-channel";
import { compareSemver, buildRecommendation, collectRuntimeHealth, checkOutdatedDependencies } from "../lib/update-diagnostics";
export type { OutdatedDependencyItem } from "../lib/update-diagnostics";
import { Router, type IRouter } from "express";
import { APP_VERSION } from "../lib/version";
import { latestReleaseUrl, releaseRepository, repositoryUrl } from "../../../../lib/release-identity.mjs";
import { emptyNotes, highlightsOf } from "../lib/release-discovery";
import { askReleaseChannel } from "../lib/release-channel";
import { updateStatus } from "../lib/release-status";
import { releaseNotesSince } from "../lib/release-history";

const APP_RELEASE_DATE = process.env["MONDOIR_CM_RELEASE_DATE"] || "2026-12-20";
import { requirePermission } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { longReply } from "../lib/long-reply";
import { createSnapshotInternal, getOrCreateBackupSettings } from "../lib/backup-engine";
import { requireRecentPassword } from "../lib/recent-password";

const router: IRouter = Router();

function getConfiguredRepo(): string {
  return releaseRepository;
}

async function buildStatusPayload() {
  const repo = getConfiguredRepo();
  const [settings, updaterState] = await Promise.all([
    getOrCreateBackupSettings(),
    Promise.resolve(readUpdaterState()),
  ]);
  const runtimeHealth = await collectRuntimeHealth(updaterState.hostTelemetry);

  const latestVersion = settings.lastKnownVersion || APP_VERSION;
  // Everything shown about a release comes from what was saved.
  const known = settings.lastKnownVersion;
  const notes = settings.lastKnownReleaseNotes || "";
  const status = updateStatus(settings, APP_VERSION);
  const updateAvailable = status === "available";
  const recommendation = buildRecommendation(APP_VERSION, latestVersion, settings.lastKnownSecurity);

  return {
    currentVersion: APP_VERSION,
    currentReleaseDate: process.env["MONDOIR_CM_RELEASE_DATE"] || "2026-12-20",
    repo,
    repoUrl: repositoryUrl,
    releaseUrl: known ? `${repositoryUrl}/releases/tag/v${known}` : `${repositoryUrl}/releases`,
    updateManifestUrl: latestReleaseUrl,
    autoCheckUpdates: Boolean(settings.autoCheckUpdates),
    lastCheckedAt: settings.lastUpdateCheckAt ? settings.lastUpdateCheckAt.toISOString() : null,
    latestVersion,
    latestReleaseDate: settings.lastKnownReleaseDate || APP_RELEASE_DATE,
    // Empty until a release is known; the screen words that itself.
    latestReleaseNotes: notes,
    releasePublished: settings.lastKnownVersion !== null,
    releaseHighlights: notes === emptyNotes(`v${known}`) ? [] : highlightsOf(notes),
    updateStatus: status,
    lastVerifiedCheckAt: settings.lastVerifiedCheckAt?.toISOString() ?? null,
    lastCheckFailure: settings.lastCheckFailure,
    updateRecommendation: recommendation,
    updateAvailable,
    eligibleForUpdate: !settings.lastCheckFailure && updaterState.offer?.repo === repo && updaterState.offer.version === latestVersion,
    updatePending: updaterState.pending,
    updateApplying: updaterState.applying,
    manualRecoveryLocked: updaterState.manualRecoveryLocked,
    activeRequestId: updaterState.activeRequestId,
    pendingTrigger: updaterState.pendingTrigger,
    hostUpdaterActive: updaterState.hostUpdaterActive,
    hostUpdaterProtocolVersion: updaterState.hostUpdaterProtocolVersion,
    hostUpdaterSupported: updaterState.hostUpdaterSupported,
    hostUpdaterInboxReady: updaterState.hostUpdaterInboxReady,
    lastUpdaterResult: updaterState.lastUpdaterResult,
    capacity:updaterState.capacity,
    recoveryNonce:updaterState.recoveryNonce,
    recoveryProgress:updaterState.recoveryProgress,
    runtimeHealth,
  };
}

router.get("/system/updates/status", requirePermission("canManageSettings"), async (_req, res, next) => {
  try {
    res.json(await buildStatusPayload());
  } catch (err) {
    next(err);
  }
});

router.get("/system/updates/notes", requirePermission("canManageSettings"), async (_req, res, next) => {
  try {
    const settings = await getOrCreateBackupSettings();
    const offered = settings.lastKnownVersion;
    const releases = offered && updateStatus(settings, APP_VERSION) === "available" ? await releaseNotesSince(APP_VERSION, offered) : null;
    res.json({ releases });
  } catch (err) {
    next(err);
  }
});

router.post("/system/updates/check", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const [answered, dependencyResult] = await Promise.allSettled([
      askReleaseChannel(),
      checkOutdatedDependencies(),
    ]);
    if (answered.status === "rejected") throw answered.reason;
    const { release, failure } = answered.value;
    const checkError = failure?.message ?? null;
    const checkErrorCode = failure?.code ?? null;
    const rateLimitResetAt = failure?.resetAt ?? null;
    const verified = !failure;

    await recordAuditEvent({
      req,
      procedure: "System Operations",
      action: "CHECK_UPDATES",
      entityType: "system",
      summary: checkError
        ? `Checked for updates and dependencies. The update check did not complete: ${checkError}`
        : `Checked for updates: ${release ? `latest release v${release.version}` : "no release published"}, ${dependencyResult.status === "fulfilled" ? dependencyResult.value.items.length : "unknown"} outdated dependencies.`,
    });

    const payload = await buildStatusPayload();
    res.json({ ...payload, checkError, checkErrorCode, rateLimitResetAt, checkVerified: verified });
  } catch (err) {
    next(err);
  }
});

router.post("/system/updates/apply", requirePermission("canManageSettings"), requireRecentPassword, longReply, async (req, res, next) => {
  try {
    const repo = getConfiguredRepo();
    const state = readUpdaterState();
    if (state.manualRecoveryLocked) {
      res.status(409).json({
        error: "Host updater is locked for manual recovery. Contact the host operator.",
        code: "MANUAL_RECOVERY_LOCKED",
      });
      return;
    }
    if (state.pending || state.applying) {
      res.status(409).json({
        error: "An update is already queued or currently applying on the host.",
        code: "UPDATE_IN_PROGRESS",
      });
      return;
    }
    if (!state.offer || state.offer.repo !== repo) {
      res.status(409).json({
        error:
          "Unattended upgrades are disabled. An operator must prepare a signed release for staging.",
        code: "HOST_UPDATER_INACTIVE",
      });
      return;
    }

    // Check before the snapshot: a request that cannot be delivered must not
    // leave a backup behind that suggests an upgrade was queued.
    if (!state.hostUpdaterInboxReady) {
      res.status(409).json({
        error: "The staging inbox is not connected to this installation. The host operator must connect it before an update can be requested.",
        code: "STAGING_INBOX_UNAVAILABLE",
      });
      return;
    }

    // Staging needs a channel that answers as itself now; a remembered release
    // does not stand in for it. The answer is saved before anything is decided.
    const { release, failure } = await askReleaseChannel();
    if (failure) {
      res.status(failure.statusCode).json({ error: failure.message, code: failure.code, resetAt: failure.resetAt });
      return;
    }

    if (!release || compareSemver(release.version, APP_VERSION) <= 0) {
      res.status(400).json({
        error: `No newer release of Mondoir Collection Manager is available. Version ${APP_VERSION} stays installed.`,
        code: "ALREADY_UP_TO_DATE",
      });
      return;
    }

    if (state.offer.version !== release.version || state.offer.tag !== release.tag ||
        (req.body?.targetVersion !== undefined && req.body.targetVersion !== release.version)) {
      res.status(409).json({code:"OFFER_MISMATCH",error:"The host has not approved this release."});
      return;
    }
    const external=state.capacity!==null;
    if(external ? (req.body?.recoveryNonce!==state.offer.nonce || state.capacity!.availableBytes<state.capacity!.requiredBytes) : req.body?.recoveryNonce!==undefined){
      res.status(409).json({error:"Host recovery offer changed. Review capacity and confirm again.",code:"RECOVERY_OFFER_CHANGED"});return;
    }
    const snapshot = external?null:(await createSnapshotInternal({
      triggerType: "pre_upgrade",
      createdBy: req.operator?.user.email ?? "system",
    })).snapshot;
    const recovery=snapshot?`Pre-upgrade snapshot (${snapshot.filename}) saved.`:"Host recovery selected. No local archive created. The operator must capture and verify the installation before cutover.";
    // The backup can take long. What was confirmed must still stand.
    const saved = await getOrCreateBackupSettings();
    if (saved.lastCheckFailure || saved.lastKnownVersion !== release.version) {
      res.status(409).json({ code: "RELEASE_STATE_CHANGED", error: "The release channel changed while the request was prepared. Check for updates and try again." });
      return;
    }
    requestStage(state.offer);
    const requestId = state.offer.nonce;

    await recordAuditEvent({
      req,
      procedure: "System Operations",
      action: "QUEUE_UPDATE",
      entityType: "system",
      summary: `Requested staging of Mondoir Collection Manager v${release.version}. ${recovery}`,
    });

    res.json({
      queued: true,
      requestId,
      targetVersion: release.version,
      preUpgradeSnapshot: snapshot?.filename??null,
      message: `${recovery} Requested operator staging of v${release.version}. No installation performed.`,
    });
  } catch (err) {
    next(err);
  }
});

router.delete("/system/updates/apply", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const state = readUpdaterState();
    if (!state.pending || state.applying || !state.offer) {
      res.status(409).json({error:"No pending stage request to withdraw."});
      return;
    }
    cancelStage();
    await recordAuditEvent({req, procedure:"System Operations",action:"CANCEL_UPDATE",entityType:"system",summary:"Withdrew signed release staging request."});
    res.json({cancelled:true});
  } catch (err) {next(err);}
});

export default router;
