import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, RotateCcw } from "lucide-react";
import { Panel, Pill, ResponsiveTable, Th, Td, EmptyState, ErrorState, SkeletonRows } from "@/components/kit";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { apiJson } from "@/components/system-ops/types";
import { useToast } from "@/hooks/use-toast";
import { useRefresh } from "@/lib/use-refresh";
import { errMsg } from "@/lib/format";
import type { MigrationBatch } from "./types";

export function BatchHistory({ locked }: { locked: boolean }) {
  const { toast } = useToast();
  const refresh = useRefresh();
  const client = useQueryClient();
  const [pending, setPending] = useState<MigrationBatch | null>(null);
  const history = useQuery({ queryKey: ["migration-batches"], queryFn: () => apiJson<MigrationBatch[]>("/migrations/batches") });
  const batches = history.data ?? [];
  const rollback = useMutation({
    mutationFn: (batch: MigrationBatch) => apiJson(`/migrations/batches/${batch.id}/rollback`, { method: "POST" }),
    onSuccess: async (_, batch) => {
      toast({ title: say("Rolled back {batchCode}", { batchCode: batch.batchCode }), description: say("Imported records removed and audit event logged.") });
      setPending(null);
      refresh();
      await client.invalidateQueries({ queryKey: ["migration-batches"] });
    },
    onError: (error) => toast({ title: say("Rollback blocked"), description: errMsg(error), variant: "destructive" }),
  });
  return (
    <>
        <Panel>
          <div className="space-y-3 p-5">
            <div>
              <div className="eyebrow">{say("Audit & Recovery")}</div>
              <h2 className="font-display text-xl font-light">{say("Migration Batch History")}</h2>
            </div>
            {history.isLoading ? (
              <SkeletonRows rows={3} />
            ) : history.isError ? (
              <ErrorState error={history.error} onRetry={() => void history.refetch()} />
            ) : batches.length === 0 ? (
              <EmptyState
                icon={<FileSpreadsheet className="h-6 w-6" />}
                title={say("No migration batches recorded yet")}
                body={say("Completed spreadsheet imports appear here with their SHA-256 fingerprint, operator identity, and guarded rollback controls.")}
              />
            ) : (
              <ResponsiveTable>
                <table className="w-full text-sm">
                  <thead className="border-b border-border bg-muted/40">
                    <tr>
                      <Th>{say("Batch")}</Th>
                      <Th>{say("Register")}</Th>
                      <Th>{say("Source File / SHA-256")}</Th>
                      <Th>{say("Counts")}</Th>
                      <Th>{say("Operator")}</Th>
                      <Th>{say("Status")}</Th>
                      <Th>{say("Action")}</Th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {batches.map((b) => (
                      <tr key={b.id}>
                        <Td className="whitespace-nowrap font-mono text-xs" dir="ltr">{b.batchCode}</Td>
                        <Td className="whitespace-nowrap capitalize">{b.entityType}</Td>
                        <Td className="min-w-[160px]">
                          <div className="text-xs font-medium">{b.sourceFilename}</div>
                          <div className="font-mono text-[11px] text-muted-foreground" dir="ltr">{b.sourceSha256.slice(0, 16)}</div>
                        </Td>
                        <Td className="whitespace-nowrap font-mono text-xs" dir="ltr">{say("+{createdCount} created / {skippedCount} skipped", { createdCount: b.createdCount, skippedCount: b.skippedCount })}</Td>
                        <Td className="min-w-[130px] text-xs">
                          <div>{b.importedBy}</div>
                          <div className="font-mono text-muted-foreground" dir="ltr">{b.createdAt.slice(0, 10)}</div>
                        </Td>
                        <Td className="whitespace-nowrap"><Pill value={b.status} /></Td>
                        <Td className="whitespace-nowrap">
                          {b.status === "committed" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={locked || rollback.isPending}
                              onClick={() => setPending(b)}
                            >
                              <RotateCcw className="me-1 h-3.5 w-3.5" />{say("Rollback")}</Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">{say("Rolled back by {rolledBackBy}", { rolledBackBy: b.rolledBackBy })}</span>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTable>
            )}
          </div>
        </Panel>
      <ConfirmDialog
        open={Boolean(pending)}
        onOpenChange={(open) => !open && setPending(null)}
        title={say("Roll back import batch")}
        description={pending ? say("Roll back {batchCode} and remove {createdCount} imported {entityType} record(s)?", { batchCode: pending.batchCode, createdCount: pending.createdCount, entityType: pending.entityType }) : ""}
        confirmLabel={say("Roll Back Batch")}
        variant="destructive"
        pending={rollback.isPending}
        onConfirm={() => {
          if (pending) rollback.mutate(pending);
        }}
      />
    </>
  );
}
