import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Mark } from "@/components/brand-mark";
import type { BackupStatus } from "@/components/system-ops/types";
import { RecoveryKey } from "@/features/backups/recovery-key";
import { say } from "@/lib/i18n/phrase";
import { sessionApi } from "@/lib/session-api";

/** The last part of setup: create the backup recovery key and keep a copy of it. */
export function RecoveryStep({ onDone }: { onDone: () => void }) {
  const status = useQuery({ queryKey: ["system-backup-status"], queryFn: () => sessionApi<BackupStatus>("/system/backups/status") });
  const key = status.data?.recoveryKey;
  return (
    <main className="min-h-[100dvh] bg-background">
      <div className="mx-auto max-w-2xl space-y-5 px-6 py-10" data-testid="panel-recovery-step">
        <div className="flex items-center gap-3">
          <Mark className="h-9 w-9" />
          <h1 className="font-serif text-2xl font-medium">{say("Save your backup recovery key")}</h1>
        </div>
        <p className="text-sm">{say("Backups are encrypted with this key. Without your own copy they cannot be opened after this server is lost.")}</p>
        <RecoveryKey status={status.data} />
        {key?.configured ? (
          <Button type="button" className="min-h-11" onClick={onDone} data-testid="button-recovery-continue">{say("Continue")}</Button>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{say("Until a recovery key is saved, backups are blocked. You can set it up under Backups.")}</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={onDone} disabled={status.isLoading} data-testid="button-recovery-later">{say("Set up later")}</Button>
          </div>
        )}
      </div>
    </main>
  );
}
