import { say, serverText } from "../../lib/i18n/phrase.ts";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch, apiJson, type BackupSnapshot, type VerifiedArchive } from "@/components/system-ops/types";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { ConnectionLost, longCall, Refused, uploadBackup } from "./transfer";
import { saveReceipt } from "./restore-receipt";
import { askRestore, usePendingRestore } from "./restore-outcome";
import { newRestoreId, readPending, keepPending, clearPending, announcePending } from "./restore-pending";
import { ensureRecentPassword } from "../confirm-password/ensure";

/** Neither failed nor done: the server has not said yet. */
class OutcomeUnknown extends Error {}

interface RestoreReply {
  message: string;
  preRestoreWarning?: string | null;
  auditWarning?: string | null;
  historyConflicts?: number;
}
/** Verify and restore one backup file. It is sent once for both steps. */
export function useRestore() {
  const { t } = useAppRuntime();
  const { toast } = useToast();
  const qc = useQueryClient();
  // A chosen file, or a backup already on the server.
  const [file, setFile] = useState<File | { name: string; size: number } | null>(null);
  const [damaged, setDamaged] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [verified, setVerified] = useState<VerifiedArchive | null>(null);
  const [importHour, setImportHour] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
    const [busy, setBusy] = useState<"verify" | "restore" | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const upload = useRef<string | null>(null);
  const uncertain = usePendingRestore() !== null && busy !== "restore";

  const reset = () => {
    setVerified(null);
    setImportHour(false);
    setConfirmed(false);
    setDamaged(false);
  };
  async function run<T>(path: string, body: object, headers?: Record<string, string>) {
    setProgress(t("sysPreparing"));
    if (file instanceof Blob)
      upload.current = await uploadBackup(apiFetch, file, upload.current, (percent) =>
        setProgress(t("sysUploading", { percent })),
      );
    setProgress(t("sysPreparing"));
    return longCall<T>(
      apiFetch,
      path,
      { ...body, uploadId: upload.current, passphrase: passphrase.trim() || undefined },
      (percent) => setProgress(t("sysWorking", { percent })),
      headers,
    );
  }
  async function perform(kind: "verify" | "restore", title: string, work: () => Promise<void>) {
    setBusy(kind);
    try {
      await work();
    } catch (e) {
      toast({
        title: e instanceof OutcomeUnknown ? say("The outcome of a restore is not known yet.") : title,
        description: e instanceof ConnectionLost ? t("sysConnectionLost") : errMsg(e),
        variant: "destructive",
      });
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }
  const verify = () =>
    perform("verify", say("Verification failed"), async () => {
      if (!file) return;
      reset();
      const res = await run<VerifiedArchive>("/system/backups/verify", {});
      if (res.verification !== "integrity" || res.valid !== true)
        throw new Error(say("Unexpected archive verification response."));
      setVerified(res);
      toast({ title: t("sysIntegrityOnly") });
    });
  // Without a password, a safety copy is made first. With one, the administrator has chosen to go on without it.
  const restore = (currentPassword?: string) =>
    perform("restore", say("Restore failed"), async () => {
      if (!file || !verified || !confirmed || readPending()) return;
      if (!(await ensureRecentPassword())) return;
      const operationId = newRestoreId();
      keepPending(operationId);
      const res = await run<RestoreReply>(
        "/system/backups/restore",
        { operationId, confirmOverwrite: true, ...(currentPassword ? { disasterRecoveryMode: true, currentPassword } : {}) },
        {
          ...(!verified.sameInstallation ? { "X-Confirm-Recovery": "true" } : {}),
          ...(importHour ? { "X-Import-Backup-Hour": "true" } : {}),
        },
      ).catch(async (error: unknown): Promise<RestoreReply> => {
        // An error or a lost connection does not say what happened. The server's record does.
        const answer = await askRestore(operationId);
        if (typeof answer !== "string" && answer.state === "committed") return { message: serverText(answer.message ?? "") };
        if (typeof answer === "string" || answer.state !== "unchanged") {
          announcePending();
          throw new OutcomeUnknown(say("The outcome of this restore is not known yet. Check it before doing anything else."));
        }
        clearPending();
        if (error instanceof Refused && error.code === "SAFETY_SNAPSHOT_FAILED_DAMAGED_HOST") setDamaged(true);
        throw error;
      });
      clearPending();
      const warnings = [
        res.preRestoreWarning,
        res.auditWarning,
        res.historyConflicts
          ? `${res.historyConflicts} archived events had an identity already used by different events. Both versions were kept and marked.`
          : null,
      ]
        .filter(Boolean)
        .join(" ");
      saveReceipt([res.message, warnings].filter(Boolean).join(" "));
      qc.clear();
      window.location.reload();
    });

  const selectStored = async (snapshot: BackupSnapshot) => {
    reset();
    setFile(null);
    await perform("verify", say("Verification failed"), async () => {
      setProgress(t("sysPreparing"));
      const staged = await apiJson<{ uploadId: string }>(`/system/backups/${snapshot.id}/stage`, { method: "POST" });
      upload.current = staged.uploadId;
      setFile({ name: snapshot.filename, size: snapshot.byteSize });
    });
  };

  return {
    file,
    passphrase,
    verified,
    importHour,
    confirmed,
    damaged,
    uncertain,
    busy,
    progress,
    select(next: File | undefined) {
      if (!next) return;
      upload.current = null;
      setFile(next);
      reset();
    },
    setPassphrase(value: string) {
      setPassphrase(value);
      reset();
    },
    setImportHour,
    setConfirmed,
    selectStored,
    verify,
    restore,
  };
}
export type RestoreFlow = ReturnType<typeof useRestore>;
