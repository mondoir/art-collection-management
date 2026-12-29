import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import {
  useListQuarantinedFiles,
  useApproveFileRemoval,
  type QuarantinedFile,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/kit";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAppRuntime } from "@/lib/settings-context";

const PAGE = 20;
export function FileQuarantine() {
  const { t } = useAppRuntime();
  const [after, setAfter] = useState<string>();
  const [open, setOpen] = useState(false);
  const query = useListQuarantinedFiles(
    { after },
    { query: { enabled: open, retry: false, gcTime: 0 } },
  );
  const removal = useApproveFileRemoval({
    mutation: {
      onSuccess: () => {
        void query.refetch();
      },
    },
  });
  const rows = query.data ?? [];
  const [chosen, setChosen] = useState<QuarantinedFile | null>(null);
  return (
    <Panel
      eyebrow={say("Storage")}
      title={say("File quarantine")}
      actions={
        <Button
          className="min-h-11"
          variant="outline"
          onClick={() => {
            setOpen(true);
            if (open) void query.refetch();
          }}
          disabled={query.isFetching || removal.isPending}
        >
          {open ? say("Refresh") : say("Review files")}
        </Button>
      }
    >
      <div className="space-y-3 p-5 text-sm">
        <p>{say("Files stay on disk for at least 30 days. Removal requires your approval, no live references and an independent copy in recovery-copies named by its SHA-256 digest. The server checks both copies before removal.")}</p>
        <div role="status">
          {query.isFetching
            ? say("Checking files…")
            : query.isError
              ? say("Could not load files. Refresh to retry.")
              : open && !rows.length
                ? say("No files on this page.")
                : null}
        </div>
        {removal.isPending && (
          <p role="status">{say("Checking the recovery copy and current references…")}</p>
        )}
        {removal.isError && (
          <p role="alert" className="text-destructive">{say("Removal not confirmed. Refresh and check the recovery copy and references before retrying.")}</p>
        )}
        {removal.isSuccess && (
          <p role="status">{say("File removed. Recovery copy retained.")}</p>
        )}
        {!query.isError &&
          rows.map((file) => (
            <div
              key={file.id}
              className="flex flex-wrap items-center justify-between gap-3 border-t py-3"
            >
              <div className="min-w-0 space-y-1">
                <p className="break-all font-medium">{file.source}</p>
                <p className="break-all font-mono text-xs text-muted-foreground">
                  {file.digest}
                </p>
                <p>{say("Held since")}{" "}{new Date(file.since).toLocaleString()}</p>
              </div>
              {file.graceElapsed ? (
                <Button
                  className="min-h-11"
                  variant="destructive"
                  disabled={removal.isPending || query.isFetching}
                  onClick={() => setChosen(file)}
                >{say("Approve removal")}</Button>
              ) : (
                <span>{say("30-day hold")}</span>
              )}
            </div>
          ))}
        <AlertDialog open={chosen !== null} onOpenChange={(next) => !next && setChosen(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{say("Permanently remove this file?")}</AlertDialogTitle>
              <AlertDialogDescription className="break-all">
                {chosen?.source}{say(". This cannot be undone in the application. The separate recovery copy is kept.")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => chosen && removal.mutate({ data: { id: chosen.id, digest: chosen.digest, confirmation: "REMOVE" } })}
              >{say("Remove permanently")}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {after && (
          <Button
            className="min-h-11"
            variant="outline"
            onClick={() => setAfter(undefined)}
          >{say("First page")}</Button>
        )}
        {rows.length === PAGE && (
          <Button
            className="min-h-11"
            variant="outline"
            onClick={() => setAfter(rows.at(-1)?.id)}
          >{say("Next page")}</Button>
        )}
      </div>
    </Panel>
  );
}
