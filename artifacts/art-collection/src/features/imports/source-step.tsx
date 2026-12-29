import { say } from "@/lib/i18n/phrase";
import { Download, Loader2, Upload } from "lucide-react";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/components/system-ops/types";
import { useToast } from "@/hooks/use-toast";
import { useAppRuntime } from "@/lib/settings-context";
import { errMsg } from "@/lib/format";
import { downloadText } from "./files";
import { SOURCE_OPTIONS, type EntityType, type SourceSystem } from "./types";
import type { Import } from "./use-import";

export function SourceStep({ flow }: { flow: Import }) {
  const { t } = useAppRuntime();
  const { toast } = useToast();
  const parsed = flow.loaded?.parsed;
  const downloadTemplate = async (target: EntityType) => {
    try {
      const res = await apiFetch(`/migrations/templates/${target}`);
      if (!res.ok) throw new Error(say("HTTP {status}", { status: res.status }));
      downloadText(`mondoir-import-template-${target}.csv`, await res.text());
    } catch (error) {
      toast({ title: say("Template download failed"), description: errMsg(error), variant: "destructive" });
    }
  };
  return (
        <Panel>
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="eyebrow">{t("wizStepProgress", { current: 1, total: 3 })}</div>
                <h2 className="font-display text-xl font-light">{t("migStep1Title")}</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                {(["locations", "artworks", "valuations"] as const).map((et) => (
                  <Button key={et} size="sm" variant="outline" onClick={() => void downloadTemplate(et)}>
                    <Download className="me-1.5 h-3.5 w-3.5" />
                    {t("migDownloadTemplate")} ({et === "locations" ? t("navLocations") : et === "artworks" ? t("navCatalogue") : t("navValuations")})
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <label className="eyebrow mb-1 block">{t("migEntityType")}</label>
                <select
                  className="inp w-full"
                  aria-label={t("migEntityType")}
                  value={flow.entityType}
                  onChange={(e) => flow.setEntity(e.target.value as EntityType)}
                >
                  <option value="locations">1. {t("navLocations")}</option>
                  <option value="artworks">2. {t("navCatalogue")}</option>
                  <option value="valuations">3. {t("navValuations")}</option>
                </select>
              </div>
              <div>
                <label className="eyebrow mb-1 block">{t("migSourceSystem")}</label>
                <select
                  className="inp w-full"
                  aria-label={t("migSourceSystem")}
                  value={flow.sourceSystem}
                  onChange={(e) => flow.setSource(e.target.value as SourceSystem)}
                >
                  {SOURCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="eyebrow mb-1 block">{t("migDuplicatePolicy")}</label>
                <select
                  className="inp w-full"
                  aria-label={t("migDuplicatePolicy")}
                  value={flow.options.duplicatePolicy}
                  onChange={(e) => flow.setOptions({ duplicatePolicy: e.target.value as "fail" | "skip" })}
                >
                  <option value="fail">{t("migPolicyFail")}</option>
                  <option value="skip">{t("migPolicySkip")}</option>
                </select>
              </div>
              <div>
                <label htmlFor="mig-date-order" className="eyebrow mb-1 block">{say("Date Convention")}</label>
                <select
                  id="mig-date-order"
                  className="inp w-full"
                  value={flow.options.dateOrder}
                  onChange={(e) => flow.setOptions({ dateOrder: e.target.value as "DMY" | "MDY" })}
                >
                  <option value="DMY">{say("DD/MM/YYYY")}</option>
                  <option value="MDY">{say("MM/DD/YYYY")}</option>
                </select>
              </div>
              <div>
                <label htmlFor="mig-decimal-locale" className="eyebrow mb-1 block">{say("Decimal Format")}</label>
                <select
                  id="mig-decimal-locale"
                  className="inp w-full"
                  value={flow.options.decimalLocale}
                  onChange={(e) => flow.setOptions({ decimalLocale: e.target.value as "standard" | "eu" })}
                >
                  <option value="standard">1,234.56</option>
                  <option value="eu">1.234,56</option>
                </select>
              </div>
              {parsed?.format === "xlsx" && parsed.availableSheets && parsed.availableSheets.length > 0 && (
                <div>
                  <label htmlFor="mig-sheet-select" className="eyebrow mb-1 block">{say("Workbook Sheet")}</label>
                  <select
                    id="mig-sheet-select"
                    className="inp w-full"
                    value={parsed.sheetName ?? ""}
                    onChange={(e) => flow.setSheet(e.target.value)}
                  >
                    {parsed.availableSheets.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-primary/50 bg-primary/5 px-4 py-2.5 text-sm font-medium text-primary hover:bg-primary/10">
                {flow.busy === "parse" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                <span>{t("migUploadBtn")}</span>
                <input
                  type="file"
                  accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden"
                  onChange={(e) => {
                    // A cancelled picker leaves the current file in place.
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) flow.open(file);
                  }}
                />
              </label>
              {parsed && (
                <div className="text-xs text-muted-foreground">{say("Loaded")}{" "}<span className="font-mono text-foreground">{parsed.filename}</span> ({parsed.format.toUpperCase()}{say(", {totalRows} rows, SHA-256", { totalRows: parsed.totalRows })}{" "}
                  <span className="font-mono">{parsed.sha256.slice(0, 12)}</span>)
                </div>
              )}
            </div>
          </div>
        </Panel>
  );
}
