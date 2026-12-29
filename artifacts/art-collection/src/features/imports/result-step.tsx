import { say, serverText } from "@/lib/i18n/phrase";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Loader2, XCircle } from "lucide-react";
import { Panel, Th, Td } from "@/components/kit";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";
import { downloadText } from "./files";
import type { ParseResponse, ValidateResponse } from "./types";
import type { Import } from "./use-import";

export function ResultStep({ flow, parsed, validation }: { flow: Import; parsed: ParseResponse; validation: ValidateResponse }) {
  const { t, settings } = useAppRuntime();
  const [confirming, setConfirming] = useState(false);
  const money = flow.entityType !== "locations";
  // Amounts are never imported into an institution that has not said what it counts in.
  const blocked = money && !settings?.currencyCode;
  const { ready, warnings, duplicates } = validation.summary;
  const adding = ready + warnings;
  return (
    <>
          <Panel>
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="eyebrow">{say("Step 3 of 3")}</div>
                  <h2 className="font-display text-xl font-light">{say("Dry-Run Reconciliation Report")}</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {validation.errorCsv && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => downloadText(`import-errors-${parsed.filename}.csv`, validation.errorCsv!)}
                    >
                      <Download className="me-1.5 h-3.5 w-3.5" />{say("Download Error Rows CSV")}</Button>
                  )}
                  <Button onClick={() => setConfirming(true)} disabled={!validation.canCommit || blocked || Boolean(flow.pending)} data-testid="button-import">
                    {flow.busy === "commit" && <Loader2 className="me-1.5 h-4 w-4 animate-spin" />}{say("Import {adding} record(s)", { adding: adding })}</Button>
                </div>
              </div>

              {blocked && (
                <p role="alert" className="rounded border border-destructive/40 p-3 text-sm text-destructive">{say("Choose the institution's currency in Settings before importing amounts.")}</p>
              )}
              {/* Said here too: the notice at the top of the page is out of sight. */}
              {flow.pending && flow.busy !== "commit" && <p className="text-sm text-destructive">{say("The result of the last import is not known yet. Do not import the file again until it is.")}</p>}
              {!validation.canCommit && <p role="alert" className="text-sm text-destructive">{say("Correct the rows with blocking errors, then run the dry run again.")}</p>}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded border border-border p-3">
                  <div className="eyebrow">{say("Total Rows")}</div>
                  <div className="font-mono text-xl">{validation.summary.total}</div>
                </div>
                <div className="rounded border border-emerald-500/30 bg-emerald-500/5 p-3">
                  <div className="eyebrow text-emerald-700 dark:text-emerald-400">{say("Ready")}</div>
                  <div className="font-mono text-xl text-emerald-700 dark:text-emerald-400">{validation.summary.ready}</div>
                </div>
                <div className="rounded border border-amber-500/30 bg-amber-500/5 p-3">
                  <div className="eyebrow text-amber-800 dark:text-amber-400">{say("Warnings")}</div>
                  <div className="font-mono text-xl text-amber-800 dark:text-amber-400">{validation.summary.warnings}</div>
                </div>
                <div className="rounded border border-border p-3">
                  <div className="eyebrow">{say("Duplicates")}</div>
                  <div className="font-mono text-xl">{validation.summary.duplicates}</div>
                </div>
                <div className="rounded border border-destructive/30 bg-destructive/5 p-3">
                  <div className="eyebrow text-destructive">{say("Blocking Errors")}</div>
                  <div className="font-mono text-xl text-destructive">{validation.summary.errors}</div>
                </div>
              </div>

              <div>
                <label className="eyebrow mb-1 block">{say("Batch Audit Note (optional)")}</label>
                <input
                  className="inp w-full"
                  value={flow.notes}
                  onChange={(e) => flow.setNotes(e.target.value)}
                  placeholder={say("Where the data came from and who checked it")}
                />
              </div>

              {validation.summary.total > validation.rows.length && (
                <div className="text-xs text-muted-foreground">
                  {t("migPreviewLimitNotice", { shown: validation.rows.length, total: validation.summary.total })}
                </div>
              )}

              <div className="max-h-72 overflow-auto rounded border border-border">
                <table className="w-full text-xs">
                  <thead className="border-b border-border bg-muted/40">
                    <tr>
                      <Th>{say("Row")}</Th>
                      <Th>{say("Status")}</Th>
                      <Th>{say("Details / Normalizations")}</Th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {validation.rows.map((r) => (
                      <tr key={r.rowIndex}>
                        <Td className="font-mono">#{r.rowIndex}</Td>
                        <Td>
                          <span className="inline-flex items-center gap-1 font-medium capitalize">
                            {r.status === "ready" && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                            {(r.status === "warning" || r.status === "duplicate") && <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />}
                            {r.status === "error" && <XCircle className="h-3.5 w-3.5 text-destructive" />}
                            {r.status}
                          </span>
                        </Td>
                        <Td>
                          {r.errors.length === 0 && r.warnings.length === 0 ? (
                            <span className="text-muted-foreground">{say("Validated cleanly")}</span>
                          ) : (
                            <div className="space-y-0.5">
                              {r.errors.map((err, idx) => (
                                <div key={`e-${idx}`} className="text-destructive">{serverText(err)}</div>
                              ))}
                              {r.warnings.map((w, idx) => (
                                <div key={`w-${idx}`} className="text-amber-800 dark:text-amber-400">{serverText(w)}</div>
                              ))}
                            </div>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </Panel>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={say("Import {adding} record(s)?", { adding: adding })}
        description={[
          `${adding} record(s) will be added and ${duplicates} duplicate row(s) skipped, all together or not at all.`,
          warnings ? `${warnings} of the added rows carry warnings.` : "",
          money ? say("An amount with no currency of its own is recorded in {value}.", { value: settings?.currencyCode }) : "",
          say("The batch can be rolled back only while the imported records have not been used."),
        ].filter(Boolean).join(" ")}
        confirmLabel={say("Import")}
        onConfirm={() => {
          setConfirming(false);
          void flow.commit();
        }}
      />
    </>
  );
}
