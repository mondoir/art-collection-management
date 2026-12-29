import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AlertChoices } from "@/components/users/alert-choices";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ErrorState, SkeletonRows } from "@/components/kit";
import { useAppRuntime } from "@/lib/settings-context";
import { errMsg, fmtDate } from "@/lib/format";
import { sessionApi, type SessionEntry } from "@/lib/session-api";

/** Your own sessions, or with `account`, another person's for an administrator. */
export function SessionsDialog({ account, onClose }: { account?: { id: number; fullName: string }; onClose: () => void }) {
  const { t } = useAppRuntime();
  const qc = useQueryClient();
  const path = account ? `/users/${account.id}/sessions` : "/auth/sessions";
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["sessions", path],
    queryFn: () => sessionApi<SessionEntry[]>(path),
    refetchInterval: 15_000,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const end = async (body: { scope?: "one" | "others" | "all"; key?: string }) => {
    setBusy(true);
    setError(null);
    try {
      await sessionApi(`${path}/revoke`, "POST", body);
      // Ending your own session returns you to sign-in.
      if (!account && (body.scope === "all" || data?.some((s) => s.current && s.key === body.key))) window.location.reload();
      await qc.invalidateQueries({ queryKey: ["sessions"] });
      await qc.invalidateQueries({ queryKey: ["presence"] });
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg border-border bg-card text-foreground">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-normal">
            {account ? `${t("sesTitle")} · ${account.fullName}` : t("sesMine")}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">{t("sesHelp")}</DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <SkeletonRows rows={2} />
        ) : isError ? (
          <ErrorState onRetry={() => void refetch()} />
        ) : data?.length ? (
          <ul className="max-h-80 divide-y divide-border overflow-auto text-xs">
            {data.map((session) => (
              <li key={session.key} className="flex items-center justify-between gap-3 py-2.5" data-testid="row-session">
                <div className="min-w-0">
                  <div className="font-medium">
                    {session.device || t("sesUnknownDevice")}
                    {session.current && <span className="ms-2 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] text-accent">{t("sesThis")}</span>}
                  </div>
                  <div className="text-muted-foreground">
                    {session.present ? t("sesPresent") : t("sesIdle")} · <span dir="ltr">{session.ipAddress}</span>
                  </div>
                  <div className="text-muted-foreground">
                    {t("sesSignedIn")}: {fmtDate(session.createdAt, "d MMM, HH:mm")} · {t("sesLastActivity")}: {fmtDate(session.lastActivityAt, "d MMM, HH:mm")}
                  </div>
                </div>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void end(account ? { key: session.key } : { scope: "one", key: session.key })}>
                  {t("sesEnd")}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-xs text-muted-foreground">{t("sesEmpty")}</p>
        )}
        {error && <div role="alert" className="text-xs text-destructive">{error}</div>}
        {!account && <AlertChoices />}
        <div className="flex flex-wrap justify-end gap-2">
          {!account && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void end({ scope: "others" })}>
              {t("sesEndOthers")}
            </Button>
          )}
          <Button size="sm" variant="destructive" disabled={busy || !data?.length} onClick={() => void end(account ? {} : { scope: "all" })}>
            {t("sesEndAll")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
