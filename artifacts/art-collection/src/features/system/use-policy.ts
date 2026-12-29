import { say, serverText } from "../../lib/i18n/phrase.ts";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch, type BackupSettings } from "@/components/system-ops/types";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

export const SETTINGS_KEY = ["system-backup-settings"];

/** The saved policy and the unsaved edits, kept apart so that a reload never takes what was typed. */
export function usePolicy(saved: BackupSettings | undefined) {
  const { t } = useAppRuntime();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Partial<BackupSettings>>({});
  const [base, setBase] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [reauth, setReauth] = useState<{ password: string; error: string | null } | null>(null);
  const dirty = Object.keys(draft).length > 0;

  const discard = () => {
    setDraft({});
    setBase(null);
    setConflict(false);
  };
  const edit = (change: Partial<BackupSettings>) => {
    if (!saved) return;
    setBase((current) => current ?? saved.revision);
    setDraft((current) => ({ ...current, ...change }));
  };

  const save = async (currentPassword?: string, revision = base) => {
    if (!saved || !dirty) return;
    setSaving(true);
    try {
      const res = await apiFetch("/system/backups/settings", {
        method: "PATCH",
        body: JSON.stringify({ ...draft, revision, currentPassword }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401 && body?.code === "REAUTH_REQUIRED") {
        setReauth({ password: "", error: currentPassword ? serverText(body.error ?? "") : null });
        return;
      }
      setReauth(null);
      if (res.status === 409 && body?.code === "STALE_REVISION") {
        setConflict(true);
        await qc.invalidateQueries({ queryKey: SETTINGS_KEY });
        return;
      }
      if (!res.ok) throw new Error(serverText(body?.error ?? "") || say("Request failed ({status})", { status: res.status }));
      qc.setQueryData(SETTINGS_KEY, body);
      discard();
      await qc.invalidateQueries({ queryKey: ["system-backup-status"] });
      toast({ title: t("sysSaved") });
    } catch (e) {
      toast({ title: t("sysSaveFailed"), description: errMsg(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return {
    values: saved && { ...saved, ...draft },
    saved,
    dirty,
    saving,
    conflict,
    reauth,
    setReauth,
    edit,
    discard,
    save,
    /** Apply the edits on top of what the other person saved. */
    saveAnyway: () => {
      if (!saved) return;
      setConflict(false);
      setBase(saved.revision);
      void save(undefined, saved.revision);
    },
  };
}
export type Policy = ReturnType<typeof usePolicy>;
