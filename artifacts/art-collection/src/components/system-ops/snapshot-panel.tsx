import { say, serverText } from "@/lib/i18n/phrase";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, HardDrive, Loader2, RotateCcw } from "lucide-react";
import { EmptyState, Field, Panel, SkeletonRows } from "@/components/kit";
import { TablePaginationFooter, TableSearchBar } from "@/components/table-controls";
import { Button } from "@/components/ui/button";
import { errMsg, fmtBytes, fmtDate } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { ReplicaStatus } from "./replica-status";
import { apiFetch, SYSTEM_OPS_API as API, type BackupSettings, type BackupSnapshot } from "./types";
import { useKeepInRange } from "@/features/paging/keep-in-range";
import { confirmThenDownload } from "@/features/confirm-password/ensure";

export const SNAPSHOTS_KEY = "system-backups";

async function readPage(page: number, size: number, q: string) {
  const res = await apiFetch(`/system/backups?${new URLSearchParams({ offset: String((page - 1) * size), limit: String(size), q })}`);
  const body = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(body)) throw new Error(serverText(body?.error ?? "") || say("Request failed ({status})", { status: res.status }));
  return { rows: body as BackupSnapshot[], total: Number(res.headers.get("x-total-count") ?? body.length) };
}

interface SnapshotPanelProps {
  settings: BackupSettings | undefined;
  passphrase: string;
  onPassphrase: (value: string) => void;
  creating: boolean;
  progress: string | null;
  onCreate: () => void;
  onRestore: (snapshot: BackupSnapshot) => void;
}

/** Make a complete backup, and the list of those that exist. */
export function SnapshotPanel({ settings, passphrase, onPassphrase, creating, progress, onCreate, onRestore }: SnapshotPanelProps) {
  const { t } = useAppRuntime();
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: [SNAPSHOTS_KEY, page, size, q], queryFn: () => readPage(page, size, q), placeholderData: keepPreviousData });
  const total = list.data?.total ?? 0;
  useKeepInRange(page, list.data && !list.isPlaceholderData ? Math.ceil(total / size) : null, setPage);
  const help = settings?.encryptionConfigured ? "sysPassphraseServer" : settings?.encryptionEnabled ? "sysPassphraseNeeded" : "sysPassphrasePlain";

  return (
    <div className="space-y-5">
      <section id="sys-now" tabIndex={-1}>
        <Panel title={t("sysBackupNow")}>
          <form
            className="space-y-3 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              onCreate();
            }}
          >
            <p className="text-sm leading-relaxed text-muted-foreground">{t("sysBackupContents")}</p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <Field label={t("sysPassphrase")} className="flex-1" hint={t(help)}>
                <input
                  type="password"
                  autoComplete="new-password"
                  className="inp"
                  minLength={8}
                  maxLength={256}
                  required={Boolean(settings?.encryptionEnabled && !settings.encryptionConfigured)}
                  value={passphrase}
                  onChange={(e) => onPassphrase(e.target.value)}
                  data-testid="input-backup-passphrase"
                />
              </Field>
              <Button type="submit" className="min-h-11" disabled={creating} data-testid="button-create-backup">
                {creating ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <HardDrive className="me-2 h-4 w-4" />}
                {t("sysBackupNow")}
              </Button>
            </div>
            {creating && <p role="status" className="text-xs text-muted-foreground" data-testid="text-backup-progress">{progress ?? t("sysPreparing")}</p>}
          </form>
        </Panel>
      </section>

      <Panel title={t("sysHistory")} actions={<span className="font-mono text-xs text-muted-foreground">{total}</span>}>
        {(total > 0 || q) && (
          <TableSearchBar query={q} onChange={(next) => { setQ(next); setPage(1); }} placeholder={t("sysSearchBackups")} total={total} />
        )}
        {list.isError ? (
          <div role="alert" className="space-y-2 p-5 text-sm">
            <p>{errMsg(list.error)}</p>
            <Button type="button" variant="outline" onClick={() => void list.refetch()}>{t("retry")}</Button>
          </div>
        ) : !list.data ? (
          <SkeletonRows rows={3} />
        ) : total === 0 ? (
          <EmptyState icon={<HardDrive className="h-6 w-6" />} title={t("sysHistory")} body={t(q ? "sysNoMatch" : "sysNoBackups")} />
        ) : (
          <>
            <div className="divide-y divide-border/70">
              {list.data.rows.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-xs font-medium text-foreground" title={s.filename}>{s.filename}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {fmtDate(s.createdAt)} · {fmtBytes(s.byteSize)} · {t(s.encrypted ? "sysEncrypted" : "sysUnencrypted")} · {s.createdBy}
                    </div>
                    <ReplicaStatus snapshot={s} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`${API}/system/backups/${s.id}/download`}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded border border-border bg-card px-3 text-xs font-medium text-foreground hover:border-accent"
                      onClick={confirmThenDownload}
                      data-testid={`link-download-backup-${s.id}`}
                    >
                      <Download className="h-3.5 w-3.5 text-accent" /> {t("download")}
                    </a>
                    <Button type="button" variant="outline" className="min-h-11" onClick={() => onRestore(s)} data-testid={`button-restore-backup-${s.id}`}>
                      <RotateCcw className="me-1.5 h-3.5 w-3.5" /> {t("sysRestoreThis")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
            <TablePaginationFooter
              page={page}
              totalPages={Math.max(1, Math.ceil(total / size))}
              pageSize={size}
              totalItems={total}
              startIndex={(page - 1) * size + 1}
              endIndex={Math.min(page * size, total)}
              onPageChange={setPage}
              onPageSizeChange={(next) => { setSize(next); setPage(1); }}
            />
          </>
        )}
      </Panel>
    </div>
  );
}
