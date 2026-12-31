import { say } from "@/lib/i18n/phrase";
import {HostRecovery} from "./host-recovery";
import { ExternalLink, Loader2, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";
import { fmtDate } from "@/lib/format";
import { releaseRepository, repositoryUrl } from "../../../../../lib/release-identity.mjs";
import type { UpdateStatus } from "./types";
import { PendingNotes } from "@/features/release-notes/pending";

interface UpdatesPanelProps {
  updates: UpdateStatus | null;
  loading: boolean;
  checkingUpdate: boolean;
  applyingUpdate: boolean;
  onCheckUpdates: () => void;
  onApplyUpdate: () => void;
  onCancelQueuedUpdate: () => void;
}

export function UpdatesPanel({
  updates,
  loading,
  checkingUpdate,
  applyingUpdate,
  onCheckUpdates,
  onApplyUpdate,
  onCancelQueuedUpdate,
}: UpdatesPanelProps) {
  const { t } = useAppRuntime();
  const repoHref = import.meta.env.VITE_DEMO_MODE !== "true" && updates?.repo === releaseRepository ? repositoryUrl : null;

  return (
    <Panel
      eyebrow={t("sysUpdatesEyebrow")}
      title={t("sysUpdatesTitle")}
      actions={
        <Button variant="outline" size="sm" onClick={onCheckUpdates} disabled={checkingUpdate || loading} data-testid="button-check-updates">
          {checkingUpdate ? <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="me-1.5 h-3.5 w-3.5" />}
          {t("sysCheckUpdates")}
        </Button>
      }
    >
      {updates && (
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-primary px-2.5 py-0.5 font-mono text-xs text-primary-foreground" data-testid="badge-current-version">
                v{updates.currentVersion}
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-[hsl(168_40%_34%/0.35)] bg-[hsl(168_40%_34%/0.1)] px-2.5 py-0.5 text-xs text-[hsl(168_40%_28%)]">
                <ShieldCheck className="h-3.5 w-3.5" />{" "}{say("Self-Hosted (Elastic License 2.0)")}</span>
              {repoHref && (
                <a
                  href={repoHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  {say("Mondoir Collection Manager releases")}
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {updates.lastCheckedAt && (
              <span className="font-mono text-[11px] text-muted-foreground">{say("Last checked:")}{" "}{fmtDate(updates.lastCheckedAt)}
                {updates.lastCheckFailure && updates.lastVerifiedCheckAt && <>{" · "}{say("Last successful check:")}{" "}{fmtDate(updates.lastVerifiedCheckAt)}</>}
              </span>
            )}
          </div>

          <HostRecovery updates={updates}/>
          {updates.updateAvailable && updates.lastCheckFailure && (
            <div role="status" className="rounded border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs" data-testid="banner-update-check-failed">{say("The last check did not succeed. What was last verified is shown.")}</div>
          )}
          {updates.updateAvailable ? (
            <div className="rounded border border-primary/40 bg-primary/5 p-4 text-xs space-y-3">
              <PendingNotes from={updates.currentVersion} to={updates.latestVersion} fallback={updates.releaseHighlights && updates.releaseHighlights.length > 0 ? (
                <ul className="list-disc space-y-1 ps-4 text-muted-foreground">
                  {updates.releaseHighlights.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">{updates.latestReleaseNotes}</p>
              )} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground">
                  {updates.updateRecommendation?.label || say("Update available")}: v{updates.currentVersion} -&gt; v{updates.latestVersion}
                </span>
                {updates.eligibleForUpdate && updates.hostUpdaterActive && updates.hostUpdaterSupported && updates.hostUpdaterInboxReady ? (
                  <Button
                    size="sm"
                    disabled={applyingUpdate || Boolean(updates.updatePending) || Boolean(updates.updateApplying) || Boolean(updates.manualRecoveryLocked)}
                    onClick={onApplyUpdate}
                    data-testid="button-apply-update"
                  >
                    {applyingUpdate || updates.updatePending || updates.updateApplying ? (
                      <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="me-1.5 h-3.5 w-3.5" />
                    )}
                    {updates.updateApplying ? say("Staging v{latestVersion}...", { latestVersion: updates.latestVersion }) : updates.recoveryNonce ? say("Request staging with host recovery") : say("Request staging of v{latestVersion}", { latestVersion: updates.latestVersion })}
                  </Button>
                ) : (
                  <code className="rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground">
                    {say("Operator approval required")}
                  </code>
                )}
              </div>
              <p className="font-medium text-foreground" data-testid="text-release-unverified">{t("sysUpdateUnverified")}</p>
              {updates.updateRecommendation?.guidance && (
                <p className="text-muted-foreground">{updates.updateRecommendation.guidance}</p>
              )}
            </div>
          ) : (
            <div className="rounded border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground" data-testid="text-update-status">
              <strong className="text-foreground">{say("Installed version: v{currentVersion}.", { currentVersion: updates.currentVersion })}</strong>{" "}
              {updates.updateStatus === "current"
                ? updates.releasePublished ? updates.latestReleaseNotes : say("No newer release has been published.")
                : updates.lastCheckedAt ? say("Update status unknown. The last check did not succeed.") : say("Select Check for updates to look for a newer release.")}
            </div>
          )}

          {(!updates.hostUpdaterActive || !updates.hostUpdaterSupported) && (
            <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs space-y-2" data-testid="banner-host-updater-inactive">
              <div className="font-semibold text-foreground">{say("Unattended upgrades are disabled")}</div>
              <p className="text-muted-foreground">{say("Ask your host operator to stop any legacy updater. A signed release can only be staged with operator approval. Staging does not install an update.")}</p>
            </div>
          )}

          {updates.hostUpdaterSupported && !updates.hostUpdaterInboxReady && (
            <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs space-y-2" data-testid="banner-staging-inbox-missing">
              <div className="font-semibold text-foreground">{say("Staging requests are not connected")}</div>
              <p className="text-muted-foreground">{say("The host has approved a release, but this installation cannot send a request to it. Ask your host operator to connect the staging inbox. Your collection is not affected.")}</p>
            </div>
          )}

          {updates.manualRecoveryLocked && (
            <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive" data-testid="banner-manual-recovery-locked">{say("Host updater requires manual operator recovery before another upgrade can be queued. Contact your host operator.")}</div>
          )}

          {updates.updatePending && !updates.manualRecoveryLocked && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground">
              <span>{say("Requested staging of")}{" "}<strong>v{updates.pendingTrigger?.targetVersion ?? updates.latestVersion}</strong>
                {updates.updateApplying ? say(" (staging on host)") : ""}
              </span>
              {!updates.updateApplying && (
                <Button type="button" variant="outline" size="sm" data-testid="button-cancel-stage" onClick={onCancelQueuedUpdate}>
                  {t("cancel")}
                </Button>
              )}
            </div>
          )}

          {updates.lastUpdaterResult?.message && (
            <div className="rounded border border-border bg-muted/30 px-3 py-2 font-mono text-[11px] text-muted-foreground">
              {updates.lastUpdaterResult.state}: {updates.lastUpdaterResult.message}
            </div>
          )}

          {updates.runtimeHealth && (
            <div className="rounded border border-border bg-background/60 p-3.5 text-xs space-y-2.5" data-testid="panel-runtime-dependencies">
              <div className="font-semibold text-foreground">{say("Runtime & Dependency Stack")}</div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground sm:grid-cols-3">
                <div>{say("Node.js:")}{" "}<span className="text-foreground">{updates.runtimeHealth.nodeVersion}</span></div>
                <div>{say("PostgreSQL:")}{" "}<span className="text-foreground">{updates.runtimeHealth.postgresVersion}</span></div>
                {updates.runtimeHealth.alpineVersion && (
                  <div>{say("Alpine OS:")}{" "}<span className="text-foreground">{updates.runtimeHealth.alpineVersion}</span></div>
                )}
                {updates.runtimeHealth.dockerVersion && (
                  <div>{say("Docker:")}{" "}<span className="text-foreground">{updates.runtimeHealth.dockerVersion}</span></div>
                )}
                {updates.runtimeHealth.composeVersion && (
                  <div>{say("Compose:")}{" "}<span className="text-foreground">{updates.runtimeHealth.composeVersion}</span></div>
                )}
                {updates.runtimeHealth.diskFreeGb !== null && (
                  <div>{say("Free disk:")}{" "}<span className="text-foreground">{say("{diskFreeGb} GB", { diskFreeGb: updates.runtimeHealth.diskFreeGb })}</span></div>
                )}
              </div>
              {updates.runtimeHealth.dependencyWarnings.length > 0 && (
                <ul className="list-disc space-y-1 ps-4 text-[11px] text-amber-800 dark:text-amber-400">
                  {updates.runtimeHealth.dependencyWarnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              )}
              {updates.runtimeHealth.outdatedDependencies && updates.runtimeHealth.outdatedDependencies.length > 0 && (
                <div className="border-t border-border pt-2" data-testid="table-outdated-dependencies">
                  <div className="mb-1 text-[11px] font-medium text-foreground">{say("Outdated Package Dependencies")}</div>
                  <div className="space-y-1 font-mono text-[11px]">
                    {updates.runtimeHealth.outdatedDependencies.map((dep) => (
                      <div key={dep.name} className="flex items-center justify-between gap-2 text-muted-foreground">
                        <span className="text-foreground">{dep.name}</span>
                        <span>
                          {dep.current} -&gt; <strong className="text-foreground">{dep.latest}</strong> ({dep.updateType})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {updates.runtimeHealth.dependenciesCheckError && (
                <div className="text-[11px] text-muted-foreground">{updates.runtimeHealth.dependenciesCheckError}</div>
              )}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
