import { say } from "@/lib/i18n/phrase";
import { Loader2 } from "lucide-react";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import type { ParseResponse } from "./types";
import type { Import } from "./use-import";

export function MappingStep({ flow, parsed }: { flow: Import; parsed: ParseResponse }) {
  return (
          <Panel>
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="eyebrow">{say("Step 2 of 3")}</div>
                  <h2 className="font-display text-xl font-light">{say("Verify Column Mapping")}</h2>
                </div>
                <Button onClick={flow.validate}>
                  {flow.busy === "validate" && <Loader2 className="me-1.5 h-4 w-4 animate-spin" />}{say("Run Dry-Run Validation")}</Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {parsed.fields.map((f) => (
                  <div key={f.key} className="rounded border border-border/70 bg-muted/20 p-2.5">
                    <label className="mb-1 flex items-center justify-between text-xs font-medium">
                      <span>{f.label}</span>
                      {f.required && <span className="text-[10px] uppercase tracking-wider text-destructive">{say("Required")}</span>}
                    </label>
                    <select
                      className="inp h-8 w-full text-xs"
                      value={flow.mapping[f.key] ?? ""}
                      aria-label={f.label}
                      onChange={(e) => flow.setColumn(f.key, e.target.value)}
                    >
                      <option value="">{say("-- Not mapped --")}</option>
                      {parsed.headers.map((h) => (
                        <option key={h} value={h}>{h}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          </Panel>
  );
}
