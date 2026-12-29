import { say, serverText } from "@/lib/i18n/phrase";
import { useRef, useState } from "react";
import { Download, Plus, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAppRuntime } from "@/lib/settings-context";
import { getEnglishStrings, SUPPORTED_LANGUAGES } from "@/lib/i18n";
import { downloadCustomLanguageTemplate, getLanguageJsonValidationError, MAX_TRANSLATION_FILE_BYTES, parseLanguageJsonEntries } from "@/lib/translation-io";
import { flattenGuidebookToKeys, loadGuidebook } from "@/lib/i18n/guidebook";

const BUILT_IN_SET = new Set(SUPPORTED_LANGUAGES.map((l) => l.code));
const CODE_RE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/;

function getCsrfHeader(): Record<string, string> {
  const match = document.cookie.match(/(?:^|;\s*)mcm_csrf=([^;]+)/);
  return match?.[1] ? { "X-CSRF-Token": decodeURIComponent(match[1]) } : {};
}

export function downloadLanguageTemplate(): void {
  void downloadCustomLanguageTemplate();
}

interface AddLanguagePanelProps {
  expectedUpdatedAt?: string;
  onClose: () => void;
  onCreated: (result: {
    code: string;
    translationOverrides?: Record<string, Record<string, string>>;
    updatedAt?: string;
  }) => void;
}

export function AddLanguagePanel({ expectedUpdatedAt, onClose, onCreated }: AddLanguagePanelProps) {
  const { toast } = useToast();
  const { t } = useAppRuntime();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [nativeLabel, setNativeLabel] = useState("");
  const [dir, setDir] = useState<"ltr" | "rtl">("ltr");
  const [parsedStrings, setParsedStrings] = useState<Record<string, string>>({});
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const enStrings = getEnglishStrings();

  const handleFileSelected = async (file: File) => {
    try {
      if (file.size > MAX_TRANSLATION_FILE_BYTES) {
        toast({
          title: t("teToastInvalidTemplate"),
          description: say("File exceeds {value} MB limit.", { value: Math.round(MAX_TRANSLATION_FILE_BYTES / (1024 * 1024)) }),
          variant: "destructive",
        });
        return;
      }
      const text = await file.text();
      const raw = JSON.parse(text) as Record<string, unknown>;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error(say("Expected a JSON object"));
      }

      if (typeof raw["code"] === "string" && raw["code"].trim()) {
        setCode(raw["code"].trim().toLowerCase());
      } else if (typeof raw["language"] === "string" && raw["language"].trim()) {
        setCode(raw["language"].trim().toLowerCase());
      }
      if (typeof raw["label"] === "string" && raw["label"].trim()) {
        setLabel(raw["label"].trim().slice(0, 60));
      }
      if (typeof raw["nativeLabel"] === "string" && raw["nativeLabel"].trim()) {
        setNativeLabel(raw["nativeLabel"].trim().slice(0, 60));
      }
      if (raw["dir"] === "rtl" || raw["dir"] === "ltr") {
        setDir(raw["dir"]);
      }

      const validGuidebookKeys = flattenGuidebookToKeys(await loadGuidebook("en"));
      const parsed = parseLanguageJsonEntries(raw, enStrings, validGuidebookKeys);
      const validationErr = getLanguageJsonValidationError(parsed);
      if (validationErr) {
        toast({
          title: t("teToastInvalidTemplate"),
          description: validationErr,
          variant: "destructive",
        });
        return;
      }

      setParsedStrings(parsed.entries);
      setLoadedFileName(file.name);
      toast({
        title: t("teToastTemplateLoaded"),
        description: t("teToastTemplateLoadedDesc", { count: Object.keys(parsed.entries).length, file: file.name }),
      });
    } catch {
      toast({
        title: t("teToastInvalidTemplate"),
        description: t("teToastInvalidTemplateDesc"),
        variant: "destructive",
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toLowerCase();
    if (!CODE_RE.test(cleanCode) || BUILT_IN_SET.has(cleanCode)) {
      toast({
        title: t("teToastInvalidCode"),
        description: t("teToastInvalidCodeDesc"),
        variant: "destructive",
      });
      return;
    }
    if (!label.trim()) {
      toast({ title: t("teToastNameRequired"), description: t("teToastNameRequiredDesc"), variant: "destructive" });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/settings/translations/custom-languages`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getCsrfHeader() },
        body: JSON.stringify({
          code: cleanCode,
          label: label.trim(),
          nativeLabel: (nativeLabel.trim() || label.trim()),
          dir,
          strings: parsedStrings,
          ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        translationOverrides?: Record<string, Record<string, string>>;
        updatedAt?: string;
        error?: string;
      };
      if (!res.ok) {
        toast({ title: t("teToastAddFailed"), description: serverText(json.error ?? "") || say("HTTP {status}", { status: res.status }), variant: "destructive" });
        return;
      }
      toast({
        title: t("teToastAdded"),
        description: t("teToastAddedDesc", { label: label.trim(), code: cleanCode }),
      });
      onCreated({
        code: cleanCode,
        translationOverrides: json.translationOverrides,
        updatedAt: json.updatedAt,
      });
    } catch {
      toast({ title: t("teToastAddFailed"), description: t("teToastNetworkError"), variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="rounded-md border border-primary/30 bg-primary/[0.03] p-4 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-medium text-foreground">{t("teAddTitle")}</h4>
          <p className="text-xs text-muted-foreground mt-0.5">{t("teAddDesc")}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0 shrink-0" onClick={onClose} aria-label={t("teCancel")}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={downloadLanguageTemplate}>
          <Download className="h-3.5 w-3.5 me-1.5" />
          {t("teStepDownload")}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFileSelected(f);
            e.target.value = "";
          }}
        />
        <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
          <Upload className="h-3.5 w-3.5 me-1.5" />
          {t("teStepUpload")}
        </Button>
        {loadedFileName && (
          <span className="text-xs text-primary font-medium">
            {t("teLoadedFile", { file: loadedFileName, count: Object.keys(parsedStrings).length })}
          </span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-xs">
          <span className="font-medium text-foreground">{t("teCodeLabel")}</span>
          <input
            className="inp font-mono text-xs"
            dir="ltr"
            required
            placeholder={say("tr, ru, ja, ur, pt-br")}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium text-foreground">{t("teEnglishNameLabel")}</span>
          <input
            className="inp text-xs"
            dir="ltr"
            required
            placeholder={say("Turkish")}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium text-foreground">{t("teNativeNameLabel")}</span>
          <input
            className="inp text-xs"
            dir={dir}
            placeholder="Türkçe"
            value={nativeLabel}
            onChange={(e) => setNativeLabel(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium text-foreground">{t("teDirLabel")}</span>
          <select className="inp text-xs" value={dir} onChange={(e) => setDir(e.target.value === "rtl" ? "rtl" : "ltr")}>
            <option value="ltr">{t("teDirLtr")}</option>
            <option value="rtl">{t("teDirRtl")}</option>
          </select>
        </label>
      </div>

      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={submitting}>
          {t("teCancel")}
        </Button>
        <Button type="submit" size="sm" disabled={submitting}>
          <Plus className="h-3.5 w-3.5 me-1.5" />
          {submitting ? t("teImporting") : t("teImportAdd")}
        </Button>
      </div>
    </form>
  );
}
