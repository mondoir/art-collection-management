import { say, serverText } from "@/lib/i18n/phrase";
import { ServerOnly } from "@/components/demo-server-notice";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Page, PageHeader, SkeletonRows } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { PermanentRegister } from "@/components/system-ops/permanent-register";
import { FileQuarantine } from "@/components/system-ops/file-quarantine";
import { InvalidDates } from "@/components/system-ops/invalid-dates";
import { UpdatesPanel } from "@/components/system-ops/updates-panel";
import { RestorePanel } from "@/components/system-ops/restore-panel";
import { PolicyPanel } from "@/components/system-ops/policy-panel";
import { SnapshotPanel, SNAPSHOTS_KEY } from "@/components/system-ops/snapshot-panel";
import { ReauthModal } from "@/components/system-ops/reauth-modal";
import { apiFetch, apiJson, type BackupSettings, type BackupSnapshot, type BackupStatus, type UpdateStatus } from "@/components/system-ops/types";
import { useToast } from "@/hooks/use-toast";
import { useLeaveGuard } from "@/lib/use-leave-guard";
import { useAppRuntime } from "@/lib/settings-context";
import { errMsg, fmtBytes } from "@/lib/format";
import { ConnectionLost, longCall } from "@/features/backups/transfer";
import { useRestore } from "@/features/backups/use-restore";
import { RestoreReceipt } from "@/features/backups/restore-receipt";
import { Overview, type Target } from "@/features/system/overview";
import { SETTINGS_KEY, usePolicy } from "@/features/system/use-policy";
import { ensureRecentPassword } from "@/features/confirm-password/ensure";

const SECTIONS = [["", "sysTabOverview"], ["backups", "sysTabBackups"], ["restore", "sysTabRestore"], ["updates", "sysTabUpdates"], ["advanced", "sysTabAdvanced"]] as const;
const STATUS_KEY = ["system-backup-status"];
const UPDATES_KEY = ["system-updates"];

/** One part failing to load says so itself and leaves the others working. */
function Loaded({ query, children }: { query: { isError: boolean; isPending: boolean; error: unknown; refetch: () => unknown }; children: ReactNode }) {
  const { t } = useAppRuntime();
  if (query.isError)
    return (
      <div role="alert" className="space-y-2 rounded border border-destructive/40 p-4 text-sm">
        <p className="font-medium">{t("sysLoadFailed")}</p>
        <p>{errMsg(query.error)}</p>
        <Button type="button" variant="outline" onClick={() => void query.refetch()}>{t("retry")}</Button>
      </div>
    );
  if (query.isPending) return <SkeletonRows rows={4} />;
  return <>{children}</>;
}

export default function SystemOps() {
  const { t, tEnum, operator } = useAppRuntime();
  const allowed = Boolean(operator?.permissions?.canManageSettings);
  const { toast } = useToast();
  const qc = useQueryClient();
  const [location, navigate] = useLocation();
  const section = location.split("/")[2] ?? "";

  const settings = useQuery({ queryKey: SETTINGS_KEY, queryFn: () => apiJson<BackupSettings>("/system/backups/settings"), enabled: allowed });
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: () => apiJson<BackupStatus>("/system/backups/status"), enabled: allowed, refetchInterval: 60_000 });
  const updates = useQuery({
    queryKey: UPDATES_KEY,
    queryFn: () => apiJson<UpdateStatus>("/system/updates/status"),
    enabled: allowed,
    placeholderData: keepPreviousData,
    // Follow the host while it works on an upgrade.
    refetchInterval: (query) => {
      const u = query.state.data;
      return u && (u.updatePending || u.capacity || (u.recoveryProgress && !["committed", "rolled-back"].includes(u.recoveryProgress.state))) ? 5000 : false;
    },
  });
  const policy = usePolicy(settings.data);
  const restoreFlow = useRestore();

  const [passphrase, setPassphrase] = useState("");
  const [creating, setCreating] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);

  const open = useCallback((name: string) => navigate(name ? `/system/${name}` : "/system"), [navigate]);
  const go = (next: Target) => {
    open(next === "sys-restore" ? "restore" : "backups");
    setTarget(next);
  };
  // Focus what a step points at, once its section is on the page.
  useEffect(() => {
    if (!target) return;
    const element = document.getElementById(target);
    if (!element) return;
    element.focus({ preventScroll: true });
    // Lists above the section can arrive after this, so keep it in place until they have.
    const align = () => element.scrollIntoView({ block: "start" });
    const observer = new ResizeObserver(align);
    observer.observe(element.closest("main") ?? document.body);
    align();
    const done = () => setTarget(null);
    const timer = window.setTimeout(done, 3000);
    const taken = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    taken.forEach((type) => window.addEventListener(type, done, { once: true }));
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      taken.forEach((type) => window.removeEventListener(type, done));
    };
  }, [target, section, settings.data]);
  // Also while a backup is being made, so it is not left by accident.
  useLeaveGuard(policy.dirty || creating || applying, t("formDiscard"));

  const refreshBackups = () => Promise.all([qc.invalidateQueries({ queryKey: [SNAPSHOTS_KEY] }), qc.invalidateQueries({ queryKey: STATUS_KEY })]);

  const createBackup = async () => {
    if (!(await ensureRecentPassword())) return;
    setCreating(true);
    try {
      const snap = await longCall<BackupSnapshot & { restoreNotice?: string | null }>(
        apiFetch,
        "/system/backups/create",
        { passphrase: passphrase.trim() || undefined },
        (percent) => setProgress(t("sysWorking", { percent })),
      );
      setPassphrase("");
      toast({ title: t("sysBackupMade"), description: [`${snap.filename} (${fmtBytes(snap.byteSize)})`, snap.restoreNotice && serverText(snap.restoreNotice), snap.replicationIssue && serverText(snap.replicationIssue)].filter(Boolean).join(". ") });
    } catch (e) {
      toast({ title: t("sysBackupFailed"), description: e instanceof ConnectionLost ? t("sysConnectionLost") : errMsg(e), variant: "destructive" });
    } finally {
      setProgress(null);
      setCreating(false);
      await refreshBackups();
    }
  };

  const restoreStored = (snapshot: BackupSnapshot) => {
    open("restore");
    void restoreFlow.selectStored(snapshot);
  };

  const checkUpdates = async () => {
    setChecking(true);
    try {
      const res = await apiJson<UpdateStatus & { checkError?: string | null }>("/system/updates/check", { method: "POST" });
      qc.setQueryData(UPDATES_KEY, res);
      if (res.checkError) {
        toast({ title: say("Update status unknown"), description: errMsg(new Error(res.checkError)), variant: "destructive" });
        return;
      }
      toast(res.updateAvailable
        ? { title: say("Version {latestVersion} available", { latestVersion: res.latestVersion }), description: say("A newer release of Mondoir Collection Manager is ready to review.") }
        : !res.releasePublished
          ? { title: say("No update available"), description: say("No newer release of Mondoir Collection Manager has been published. Version {currentVersion} stays installed.", { currentVersion: res.currentVersion }) }
          : { title: say("Mondoir Collection Manager is up to date"), description: say("Version {currentVersion} is the latest release.", { currentVersion: res.currentVersion }) });
    } catch (e) {
      toast({ title: say("Update check failed"), description: errMsg(e), variant: "destructive" });
    } finally {
      setChecking(false);
    }
  };

  const applyUpdate = async () => {
    if (!(await ensureRecentPassword())) return;
    setApplying(true);
    try {
      const res = await longCall<{ message: string }>(apiFetch, "/system/updates/apply", { targetVersion: updates.data?.latestVersion, recoveryNonce: updates.data?.recoveryNonce ?? undefined }, () => {});
      toast({ title: say("Release staging requested"), description: res.message });
      await updates.refetch();
    } catch (e) {
      toast({ title: say("Update blocked"), description: e instanceof ConnectionLost ? t("sysConnectionLost") : errMsg(e), variant: "destructive" });
      // The server saved why. The screen must not keep offering what was refused.
      await updates.refetch();
    } finally {
      setApplying(false);
    }
  };

  const cancelUpdate = async () => {
    try {
      await apiJson("/system/updates/apply", { method: "DELETE" });
      toast({ title: t("sysUpdateCancelled") });
      await updates.refetch();
    } catch (e) {
      toast({ title: say("Could not cancel staging request"), description: errMsg(e), variant: "destructive" });
    }
  };

  if (!operator) {
    return (
      <Page>
        <SkeletonRows rows={5} />
      </Page>
    );
  }

  if (!allowed) {
    return (
      <Page>
        <PageHeader eyebrow={t("sysEyebrow")} title={t("settingsAdminBlockedTitle")} desc={t("settingsAdminBlockedDesc", { role: tEnum(operator.user.role) })} />
        <Link href="/">
          <Button variant="outline" size="sm">{t("settingsAdminBlockedAction")}</Button>
        </Link>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader eyebrow={t("sysEyebrow")} title={t("sysTitle")} desc={t("sysDesc")} />
      <RestoreReceipt />
      <nav aria-label={t("sysTitle")} className="mb-6 flex flex-wrap gap-1 border-b border-border">
        {SECTIONS.map(([name, label]) => (
          <Link
            key={name}
            href={name ? `/system/${name}` : "/system"}
            aria-current={section === name ? "page" : undefined}
            className={`inline-flex min-h-11 items-center border-b-2 px-3 text-sm ${section === name ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {t(label)}
          </Link>
        ))}
      </nav>

      {section === "" && (
        <Loaded query={status}>
          <Loaded query={settings}>{settings.data && status.data && <Overview settings={settings.data} status={status.data} go={go} />}</Loaded>
        </Loaded>
      )}

      {section === "backups" && (
        <ServerOnly>
        <div className="space-y-5">
          <SnapshotPanel
            settings={settings.data}
            passphrase={passphrase}
            onPassphrase={setPassphrase}
            creating={creating}
            progress={progress}
            onCreate={createBackup}
            onRestore={restoreStored}
          />
          <Loaded query={settings}>
            <PolicyPanel policy={policy} status={status.data} />
          </Loaded>
        </div>
        </ServerOnly>
      )}

      {section === "restore" && <ServerOnly><RestorePanel flow={restoreFlow} currentVersion={updates.data?.currentVersion} hasServerKey={status.data?.passphraseOnServer} /></ServerOnly>}

      {section === "updates" && (
        <ServerOnly><Loaded query={updates}>
          <UpdatesPanel
            updates={updates.data ?? null}
            loading={updates.isPending}
            checkingUpdate={checking}
            applyingUpdate={applying}
            onCheckUpdates={checkUpdates}
            onApplyUpdate={applyUpdate}
            onCancelQueuedUpdate={cancelUpdate}
          />
        </Loaded></ServerOnly>
      )}

      {section === "advanced" && (
        <div className="space-y-5">
          <PermanentRegister />
          <FileQuarantine />
          <InvalidDates />
        </div>
      )}

      <ReauthModal
        open={policy.reauth !== null}
        password={policy.reauth?.password ?? ""}
        error={policy.reauth?.error ?? null}
        saving={policy.saving}
        onPasswordChange={(password) => policy.setReauth({ password, error: policy.reauth?.error ?? null })}
        onErrorChange={(error) => policy.setReauth({ password: policy.reauth?.password ?? "", error })}
        onClose={() => policy.setReauth(null)}
        onSubmit={(password) => void policy.save(password)}
      />
    </Page>
  );
}
