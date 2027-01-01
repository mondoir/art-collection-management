import { say, serverText } from "@/lib/i18n/phrase";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetOrgSettingsQueryKey } from "@workspace/api-client-react";
import { Download, Languages, Plus, Search, Upload } from "lucide-react";
import { Panel } from "@/components/kit";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AddLanguagePanel, downloadLanguageTemplate } from "@/components/add-language-panel";
import { exportLanguageJson, getLanguageJsonValidationError, MAX_TRANSLATION_FILE_BYTES, parseLanguageJsonEntries } from "@/lib/translation-io";
import { flattenGuidebookToKeys, loadGuidebook } from "@/lib/i18n/guidebook";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAppRuntime } from "@/lib/settings-context";
import {
  getEnglishEnums,
  getEnglishErrors,
  getEnglishStrings,
  getTranslationOverrides,
  isRtlLanguage,
  loadLocale,
  setTranslationOverrides,
  type SupportedLanguage,
} from "@/lib/i18n";

import { TranslationFooter } from "./translation-footer";
import { TranslationTable } from "./translation-table";

const PAGE_SIZE = 40;
type TranslationCategory = "all" | "ui" | "enum" | "err" | "gb";

function getCsrfHeader(): Record<string, string> {
  const match = document.cookie.match(/(?:^|;\s*)mcm_csrf=([^;]+)/);
  return match?.[1] ? { "X-CSRF-Token": decodeURIComponent(match[1]) } : {};
}

export function TranslationEditor({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { lang: activeLang, settings, availableLanguages, setLang, t } = useAppRuntime();
  const [selectedLang, setSelectedLang] = useState<SupportedLanguage>(activeLang);
  const [showAddLanguage, setShowAddLanguage] = useState(false);
  const [defaults, setDefaults] = useState<Record<string, string>>({});
  const [enAll, setEnAll] = useState<Record<string, string>>(() => ({
    ...getEnglishStrings(),
    ...Object.fromEntries(Object.entries(getEnglishEnums()).map(([k, v]) => [`enum.${k}`, v])),
    ...Object.fromEntries(Object.entries(getEnglishErrors()).map(([k, v]) => [`err.${k}`, v])),
  }));
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [baselineUpdatedAt, setBaselineUpdatedAt] = useState<string | undefined>(undefined);
  const [isDirty, setIsDirty] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<TranslationCategory>("all");
  const [modifiedOnly, setModifiedOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [loadingLocale, setLoadingLocale] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const enStrings = useMemo(() => getEnglishStrings(), []);
  const uiKeys = useMemo(() => Object.keys(enStrings), [enStrings]);
  const allKeys = useMemo(() => Object.keys(enAll), [enAll]);

  const savedAll = useMemo(() => {
    const fromSettings = (settings as { translationOverrides?: Record<string, Record<string, string>> } | null)?.translationOverrides;
    return fromSettings ?? getTranslationOverrides();
  }, [settings]);

  // R15-10 & R18-07: Load ALL 4 categories (UI, enum, error, guidebook) for the selected locale
  const loadedLangRef = useRef<SupportedLanguage | null>(null);
  useEffect(() => {
    let cancelled = false;
    const switchingLang = loadedLangRef.current !== selectedLang;
    if (!switchingLang && isDirty) return;
    setLoadingLocale(true);
    void Promise.all([loadLocale(selectedLang), loadGuidebook(selectedLang), loadGuidebook("en")]).then(
      ([locBundle, locGb, enGb]) => {
        if (cancelled) return;
        loadedLangRef.current = selectedLang;
        setEnAll({
          ...enStrings,
          ...Object.fromEntries(Object.entries(getEnglishEnums()).map(([k, v]) => [`enum.${k}`, v])),
          ...Object.fromEntries(Object.entries(getEnglishErrors()).map(([k, v]) => [`err.${k}`, v])),
          ...flattenGuidebookToKeys(enGb),
        });
        setDefaults({
          ...locBundle.strings,
          ...Object.fromEntries(Object.entries(getEnglishEnums()).map(([k, v]) => [`enum.${k}`, locBundle.enums[k] ?? v])),
          ...Object.fromEntries(Object.entries(getEnglishErrors()).map(([k, v]) => [`err.${k}`, locBundle.errors[k] ?? v])),
          ...flattenGuidebookToKeys(locGb),
        });
        setDraft({ ...(savedAll[selectedLang] ?? {}) });
        setBaselineUpdatedAt((settings as { updatedAt?: string } | null)?.updatedAt);
        setIsDirty(false);
        if (switchingLang) setPage(0);
        setLoadingLocale(false);
      },
    );
    return () => { cancelled = true; };
  }, [selectedLang, savedAll, settings, isDirty, enStrings]);

  const selectedLangOption = useMemo(
    () => availableLanguages.find((l) => l.code === selectedLang),
    [availableLanguages, selectedLang],
  );
  const isTargetRtl = selectedLangOption ? selectedLangOption.dir === "rtl" : isRtlLanguage(selectedLang);
  const isSelectedCustom = Boolean(selectedLangOption?.isCustom);

  const filteredKeys = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allKeys.filter((key) => {
      if (category === "ui" && (key.startsWith("enum.") || key.startsWith("err.") || key.startsWith("gb."))) return false;
      if (category === "enum" && !key.startsWith("enum.")) return false;
      if (category === "err" && !key.startsWith("err.")) return false;
      if (category === "gb" && !key.startsWith("gb.")) return false;
      const hasOverride = Boolean(draft[key] && draft[key]!.trim() !== "" && draft[key]!.trim() !== (defaults[key] ?? "").trim());
      if (modifiedOnly && !hasOverride) return false;
      if (!q) return true;
      const enVal = (enAll[key] ?? "").toLowerCase();
      const defVal = (defaults[key] ?? "").toLowerCase();
      const curVal = (draft[key] ?? "").toLowerCase();
      return key.toLowerCase().includes(q) || enVal.includes(q) || defVal.includes(q) || curVal.includes(q);
    });
  }, [allKeys, enAll, defaults, draft, search, modifiedOnly, category]);

  const totalPages = Math.max(1, Math.ceil(filteredKeys.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleKeys = filteredKeys.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const modifiedCount = useMemo(
    () =>
      allKeys.filter((k) => Boolean(draft[k] && draft[k]!.trim() !== "" && draft[k]!.trim() !== (defaults[k] ?? "").trim())).length,
    [allKeys, draft, defaults],
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      const cleanPayload: Record<string, string> = {};
      for (const [k, v] of Object.entries(draft)) {
        const trimmed = v.trim();
        if (trimmed && trimmed !== (defaults[k] ?? "").trim()) {
          cleanPayload[k] = trimmed;
        }
      }
      const expectedUpdatedAt = baselineUpdatedAt ?? (settings as { updatedAt?: string } | null)?.updatedAt;
      const res = await fetch(`${import.meta.env.BASE_URL}api/settings/translations/${selectedLang}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getCsrfHeader() },
        body: JSON.stringify({
          overrides: cleanPayload,
          ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        translationOverrides?: Record<string, Record<string, string>>;
        updatedAt?: string;
        error?: string;
      };
      if (!res.ok) {
        toast({ title: t("teToastSaveFailed"), description: serverText(json.error ?? "") || say("HTTP {status}", { status: res.status }), variant: "destructive" });
        return;
      }
      if (json.updatedAt) setBaselineUpdatedAt(json.updatedAt);
      setIsDirty(false);
      if (json.translationOverrides) {
        setTranslationOverrides(json.translationOverrides);
      }
      await qc.invalidateQueries({ queryKey: getGetOrgSettingsQueryKey() });
      toast({
        title: t("teToastSaved"),
        description: t("teToastSavedDesc", { count: Object.keys(cleanPayload).length, lang: selectedLangOption?.label ?? selectedLang }),
      });
    } catch {
      toast({ title: t("teToastSaveFailed"), description: t("teToastNetworkError"), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const [confirmAction, setConfirmAction] = useState<
    | { kind: "reset" }
    | { kind: "delete" }
    | { kind: "switch"; nextLang: SupportedLanguage }
    | null
  >(null);

  const handleResetLanguage = () => {
    setConfirmAction({ kind: "reset" });
  };

  const executeResetLanguage = async () => {
    setSaving(true);
    try {
      const expectedUpdatedAt = baselineUpdatedAt ?? (settings as { updatedAt?: string } | null)?.updatedAt;
      const res = await fetch(`${import.meta.env.BASE_URL}api/settings/translations/${selectedLang}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getCsrfHeader() },
        body: JSON.stringify(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
      });
      const json = (await res.json().catch(() => ({}))) as {
        translationOverrides?: Record<string, Record<string, string>>;
        updatedAt?: string;
        error?: string;
      };
      if (!res.ok) {
        toast({ title: t("teToastResetFailed"), description: serverText(json.error ?? "") || say("HTTP {status}", { status: res.status }), variant: "destructive" });
        return;
      }
      setDraft({});
      if (json.updatedAt) setBaselineUpdatedAt(json.updatedAt);
      setIsDirty(false);
      if (json.translationOverrides) {
        setTranslationOverrides(json.translationOverrides);
      }
      await qc.invalidateQueries({ queryKey: getGetOrgSettingsQueryKey() });
      toast({ title: t("teToastReset"), description: t("teToastResetDesc") });
    } catch {
      toast({ title: t("teToastResetFailed"), description: t("teToastNetworkError"), variant: "destructive" });
    } finally {
      setSaving(false);
      setConfirmAction(null);
    }
  };

  const handleDeleteCustomLanguage = () => {
    if (!isSelectedCustom) return;
    setConfirmAction({ kind: "delete" });
  };

  const executeDeleteCustomLanguage = async () => {
    if (!isSelectedCustom) return;
    const langLabel = selectedLangOption?.label ?? selectedLang;
    setSaving(true);
    try {
      const expectedUpdatedAt = baselineUpdatedAt ?? (settings as { updatedAt?: string } | null)?.updatedAt;
      const res = await fetch(`${import.meta.env.BASE_URL}api/settings/translations/custom-languages/${encodeURIComponent(selectedLang)}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...getCsrfHeader() },
        body: JSON.stringify(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
      });
      const json = (await res.json().catch(() => ({}))) as {
        translationOverrides?: Record<string, Record<string, string>>;
        resetActiveLang?: boolean;
        updatedAt?: string;
        error?: string;
      };
      if (!res.ok) {
        toast({ title: t("teToastDeleteFailed"), description: serverText(json.error ?? "") || say("HTTP {status}", { status: res.status }), variant: "destructive" });
        return;
      }
      if (json.updatedAt) setBaselineUpdatedAt(json.updatedAt);
      if (json.translationOverrides) setTranslationOverrides(json.translationOverrides);
      setIsDirty(false);
      setSelectedLang("en");
      if (json.resetActiveLang || activeLang === selectedLang) {
        setLang("en");
      }
      await qc.invalidateQueries({ queryKey: getGetOrgSettingsQueryKey() });
      toast({ title: t("teToastDeleted"), description: t("teToastDeletedDesc", { label: langLabel, code: selectedLang }) });
    } catch {
      toast({ title: t("teToastDeleteFailed"), description: t("teToastNetworkError"), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleExportJson = () => {
    const opt = selectedLangOption ?? { code: selectedLang, label: selectedLang, nativeLabel: selectedLang, dir: "ltr" as const };
    void exportLanguageJson(opt, uiKeys, enStrings, defaults, draft);
  };

  const handleImportJson = async (file: File) => {
    try {
      if (file.size > MAX_TRANSLATION_FILE_BYTES) {
        toast({
          title: t("teToastInvalidJson"),
          description: say("File exceeds {value} MB limit.", { value: Math.round(MAX_TRANSLATION_FILE_BYTES / (1024 * 1024)) }),
          variant: "destructive",
        });
        return;
      }
      const raw = JSON.parse(await file.text()) as Record<string, unknown>;
      const validGuidebookKeys = flattenGuidebookToKeys(await loadGuidebook("en"));
      const parsed = parseLanguageJsonEntries(raw, enStrings, validGuidebookKeys);
      const validationErr = getLanguageJsonValidationError(parsed);
      if (validationErr) {
        toast({ title: t("teToastInvalidJson"), description: validationErr, variant: "destructive" });
        return;
      }
      const next: Record<string, string> = { ...draft };
      for (const [k, val] of Object.entries(parsed.entries)) {
        if (val && val !== (defaults[k] ?? "").trim()) next[k] = val;
        else delete next[k];
      }
      setDraft(next);
      setIsDirty(true);
      toast({ title: t("teToastFileLoaded"), description: t("teToastFileLoadedDesc") });
    } catch {
      toast({ title: t("teToastInvalidJson"), description: t("teToastInvalidJsonDesc"), variant: "destructive" });
    }
  };

  return (
    <div className="mt-6" data-lists-message-keys>
      <Panel
        title={t("teTitle")}
        eyebrow={t("teEyebrow")}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {canEdit && (
              <>
                <Button type="button" variant="outline" size="sm" onClick={downloadLanguageTemplate}>
                  <Download className="h-3.5 w-3.5 me-1.5" />
                  {t("teTemplateJson")}
                </Button>
                <Button type="button" variant="default" size="sm" onClick={() => setShowAddLanguage((v) => !v)}>
                  <Plus className="h-3.5 w-3.5 me-1.5" />
                  {t("teAddLanguage")}
                </Button>
              </>
            )}
            <Button type="button" variant="outline" size="sm" onClick={handleExportJson}>
              <Download className="h-3.5 w-3.5 me-1.5" />
              {t("teExportJson")}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportJson(f);
                e.target.value = "";
              }}
            />
            {canEdit && (
              <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-3.5 w-3.5 me-1.5" />
                {t("teImportJson")}
              </Button>
            )}
          </div>
        }
      >
        <div className="p-5 space-y-4">
          {showAddLanguage && canEdit && (
            <AddLanguagePanel
              expectedUpdatedAt={baselineUpdatedAt ?? (settings as { updatedAt?: string } | null)?.updatedAt}
              onClose={() => setShowAddLanguage(false)}
              onCreated={async ({ code, translationOverrides, updatedAt }) => {
                if (updatedAt) setBaselineUpdatedAt(updatedAt);
                if (translationOverrides) setTranslationOverrides(translationOverrides);
                setShowAddLanguage(false);
                setIsDirty(false);
                await qc.invalidateQueries({ queryKey: getGetOrgSettingsQueryKey() });
                setSelectedLang(code);
              }}
            />
          )}
          <p className="text-xs text-muted-foreground leading-relaxed">{t("teDesc")}</p>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Languages className="h-4 w-4 text-primary shrink-0" />
              <select
                className="inp w-56"
                lang={selectedLang}
                value={selectedLang}
                onChange={(e) => {
                  const nextLang = e.target.value as SupportedLanguage;
                  const savedForCurrent = savedAll[selectedLang] ?? {};
                  const hasUnsaved = JSON.stringify(draft) !== JSON.stringify(savedForCurrent);
                  if (hasUnsaved) {
                    setConfirmAction({ kind: "switch", nextLang });
                    return;
                  }
                  setSelectedLang(nextLang);
                }}
                aria-label={t("teTitle")}
              >
                {availableLanguages.map((opt) => (
                  <option key={opt.code} value={opt.code} lang={opt.code}>
                    {opt.nativeLabel} ({opt.label}){opt.dir === "rtl" ? " - RTL" : ""}{opt.isCustom ? ` (${t("teCustomBadge")})` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative basis-full sm:basis-auto sm:flex-1 sm:min-w-[220px]">
              <Search className="pointer-events-none h-3.5 w-3.5 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                className="inp ps-9"
                aria-label={t("teSearchPlaceholder")}
                placeholder={t("teSearchPlaceholder")}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={modifiedOnly}
                onChange={(e) => { setModifiedOnly(e.target.checked); setPage(0); }}
              />
              {t("teModifiedOnly")} ({modifiedCount})
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={say("Translation categories")}>
            {([
              ["all", say("All ({count})", { count: allKeys.length })],
              ["ui", say("Interface ({count})", { count: uiKeys.length })],
              ["enum", say("Catalogue values ({count})", { count: allKeys.filter((k) => k.startsWith("enum.")).length })],
              ["err", say("Errors ({count})", { count: allKeys.filter((k) => k.startsWith("err.")).length })],
              ["gb", say("Guidebook ({count})", { count: allKeys.filter((k) => k.startsWith("gb.")).length })],
            ] as const).map(([cat, label]) => (
              <Button
                key={cat}
                type="button"
                size="sm"
                role="tab"
                aria-selected={category === cat}
                variant={category === cat ? "default" : "outline"}
                className="h-7 text-xs px-2.5"
                onClick={() => { setCategory(cat); setPage(0); }}
              >
                {label}
              </Button>
            ))}
          </div>

          <TranslationTable
            {...{ canEdit, loadingLocale, visibleKeys, defaults, draft, enAll, selectedLang, isTargetRtl, setDraft, setIsDirty }}
            languageLabel={selectedLangOption?.label ?? selectedLang}
          />

          <TranslationFooter
            {...{ canEdit, saving, isSelectedCustom, modifiedCount, safePage, totalPages, setPage }}
            total={filteredKeys.length}
            pageSize={PAGE_SIZE}
            onDelete={handleDeleteCustomLanguage}
            onReset={handleResetLanguage}
            onSave={handleSave}
          />
        </div>
      </Panel>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={
          confirmAction?.kind === "delete"
            ? t("teDeleteLanguage")
            : confirmAction?.kind === "reset"
              ? t("teResetLanguage")
              : say("Discard unsaved changes?")
        }
        description={
          confirmAction?.kind === "delete"
            ? t("teDeleteConfirm", { language: selectedLangOption?.label ?? selectedLang, code: selectedLang })
            : confirmAction?.kind === "reset"
              ? t("teResetConfirm", { language: selectedLangOption?.label ?? selectedLang })
              : t("teUnsavedSwitchConfirm")
        }
        confirmLabel={
          confirmAction?.kind === "delete"
            ? t("teDeleteLanguage")
            : confirmAction?.kind === "reset"
              ? t("teResetLanguage")
              : say("Discard & Switch")
        }
        variant={confirmAction?.kind === "delete" ? "destructive" : "default"}
        pending={saving}
        onConfirm={() => {
          if (!confirmAction) return;
          if (confirmAction.kind === "reset") {
            void executeResetLanguage();
            return;
          }
          if (confirmAction.kind === "delete") {
            void executeDeleteCustomLanguage().finally(() => setConfirmAction(null));
            return;
          }
          setSelectedLang(confirmAction.nextLang);
          setConfirmAction(null);
        }}
      />
    </div>
  );
}
