import type { Dispatch, SetStateAction } from "react";
import { RotateCcw } from "lucide-react";
import { say } from "@/lib/i18n/phrase";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";
import { MAX_GUIDEBOOK_TRANSLATION_LEN, MAX_UI_TRANSLATION_LEN } from "@/lib/translation-io";

/** One page of terms: the English beside its translation, edited in place. */
export function TranslationTable({ canEdit, loadingLocale, visibleKeys, defaults, draft, enAll, selectedLang, languageLabel, isTargetRtl, setDraft, setIsDirty }: {
  canEdit: boolean;
  loadingLocale: boolean;
  visibleKeys: string[];
  defaults: Record<string, string>;
  draft: Record<string, string>;
  enAll: Record<string, string>;
  selectedLang: string;
  languageLabel: string;
  isTargetRtl: boolean;
  setDraft: Dispatch<SetStateAction<Record<string, string>>>;
  setIsDirty: (dirty: boolean) => void;
}) {
  const { t } = useAppRuntime();
  return (
    <div className="border border-border rounded overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-muted/40 border-b border-border text-start">
            <th className="p-2.5 font-medium text-muted-foreground w-[42%] text-start">{t("teColEnglish")}</th>
            <th className="p-2.5 font-medium text-muted-foreground w-[48%] text-start">
              {t("teColTranslation", { language: languageLabel })}
            </th>
            <th className="p-2.5 font-medium text-muted-foreground w-[10%] text-end">{t("teRevertDefault")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {loadingLocale ? (
            <tr>
              <td colSpan={3} className="p-6 text-center text-muted-foreground">{say("Loading language dictionary...")}</td>
            </tr>
          ) : visibleKeys.length === 0 ? (
            <tr>
              <td colSpan={3} className="p-6 text-center text-muted-foreground">{say("No matching terms found.")}</td>
            </tr>
          ) : (
            visibleKeys.map((key) => {
              const defaultVal = defaults[key] ?? enAll[key] ?? "";
              const currentVal = draft[key] !== undefined ? draft[key]! : defaultVal;
              const isModified = Boolean(draft[key] && draft[key]!.trim() !== "" && draft[key]!.trim() !== defaultVal.trim());
              return (
                <tr key={key} className={isModified ? "bg-primary/5" : ""}>
                  <td className="p-2.5 align-top" dir="ltr">
                    <div className="text-foreground leading-snug">{enAll[key]}</div>
                    <div className="font-mono text-[10px] text-muted-foreground mt-0.5">{key}</div>
                  </td>
                  <td className="p-2.5 align-top">
                    <input
                      className={`inp py-1.5 ${isTargetRtl ? "text-sm leading-relaxed" : "text-xs"}`}
                      aria-label={say("Translation for {key} ({key2})", { key: enAll[key], key2: key })}
                      maxLength={key.startsWith("gb.") ? MAX_GUIDEBOOK_TRANSLATION_LEN : MAX_UI_TRANSLATION_LEN}
                      lang={selectedLang}
                      dir={isTargetRtl ? "rtl" : "ltr"}
                      value={currentVal}
                      disabled={!canEdit}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setDraft((prev) => ({ ...prev, [key]: nextVal }));
                        setIsDirty(true);
                      }}
                    />
                  </td>
                  <td className="p-2.5 align-top text-end">
                    {isModified && canEdit && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2"
                        title={say("Revert to built-in default")}
                        onClick={() => {
                          setDraft((prev) => {
                            const copy = { ...prev };
                            delete copy[key];
                            return copy;
                          });
                          setIsDirty(true);
                        }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
