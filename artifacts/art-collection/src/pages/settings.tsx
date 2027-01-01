import { countriesByName, currencyName } from "@/lib/i18n/place-names";
import { say } from "@/lib/i18n/phrase";
import { isStale } from "@/lib/rebase-draft";
import {CurrencyRepair} from "@/features/currency/repair";
import { Link } from "wouter";
import { useEffect, useState } from "react";
import { Compass, Globe, Loader2, Save, ShieldAlert } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetOrgSettings,
  useUpdateOrgSettings,
  getGetOrgSettingsQueryKey,
} from "@workspace/api-client-react";
import { Page, PageHeader, Panel, Field, SkeletonRows, ErrorState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useLeaveGuard } from "@/lib/use-leave-guard";
import { useAppRuntime } from "@/lib/settings-context";
import { loadLocale, normalizeLangCode, translate } from "@/lib/i18n";
import { CURRENCY_PRESETS, errMsg } from "@/lib/format";
import { ALL_COUNTRIES, ALL_CURRENCIES, unavailableCurrency } from "@/lib/geo-data";
import { TranslationEditor } from "@/components/translation-editor";
import {
  detectLocalRegion,
  NUMBER_FORMAT_OPTIONS,
  type RegionProfile,
} from "@/lib/region-defaults";

export default function Settings() {
  const { data, isLoading, isError, refetch } = useGetOrgSettings();
  const { operator, lang, setLang, t, tEnum, tError, availableLanguages } = useAppRuntime();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [organizationName, setOrganizationName] = useState("");
  const [language, setLanguage] = useState<string>(lang);
  const [regionCountry, setRegionCountry] = useState("");
  const [currencyCode, setCurrencyCode] = useState("");
  const [currencySymbol, setCurrencySymbol] = useState("");
  const [locale, setLocale] = useState("en");
  const [timezone, setTimezone] = useState("UTC");
  const [dateFormat, setDateFormat] = useState("d MMM yyyy");
  const [taxLabel, setTaxLabel] = useState("Tax");
  const [taxRatePct, setTaxRatePct] = useState("0");
  const [publicPortalTitle, setPublicPortalTitle] = useState("");
  const [publicPortalDescription, setPublicPortalDescription] = useState("");
  const [publicBaseUrl, setPublicBaseUrl] = useState("");

  // The revision the form was filled from. A background refetch must neither
  // replace what is being typed nor silently move this forward.
  const [loaded, setLoaded] = useState<number>();
  const [dirty, setDirty] = useState(false);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (!data || dirty) return;
    setLoaded(data.revision);
    setOrganizationName(data.organizationName);
    setLanguage(data.language || "en");
    setRegionCountry(data.regionCountry);
    setCurrencyCode(data.currencyCode);
    setCurrencySymbol(data.currencySymbol);
    setLocale(data.locale);
    setTimezone(data.timezone);
    setDateFormat(data.dateFormat);
    setTaxLabel(data.taxLabel);
    setTaxRatePct(String(data.taxRatePct));
    setPublicPortalTitle(data.publicPortalTitle);
    setPublicPortalDescription(data.publicPortalDescription);
    setPublicBaseUrl(data.publicBaseUrl ?? "");
  }, [data, dirty]);

  const save = useUpdateOrgSettings({
    mutation: {
      onSuccess: (updated) => {
        setDirty(false);
        setStale(false);
        qc.setQueryData(getGetOrgSettingsQueryKey(), updated);
        if (updated.language) setLang(updated.language);
        qc.invalidateQueries();
        // Said in the language just saved, once its words have arrived.
        const next = normalizeLangCode(updated.language || lang);
        void loadLocale(next).then(() => toast({
          title: translate(next, "settingsSavedToast"),
          description: `${updated.regionCountry} : ${updated.currencyCode}`,
        }));
      },
      onError: (e) => {
        if (isStale(e)) setStale(true);
        else toast({ title: t("settingsSaveFailed"), description: tError(e, errMsg(e)), variant: "destructive" });
      },
    },
  });

  const currencyLocked = Boolean((data as { currencyLocked?: boolean } | undefined)?.currencyLocked);

  const applyRegionProfile = (profile: RegionProfile, includeLanguage = false) => {
    setRegionCountry(profile.country);
    if (!currencyLocked) {
      setCurrencyCode(profile.currencyCode);
      setCurrencySymbol(profile.currencySymbol);
    }
    setLocale(profile.locale);
    setTimezone(profile.timezone);
    setDateFormat(profile.dateFormat);
    setTaxLabel(profile.taxLabel);
    setTaxRatePct(String(profile.taxRatePct));
    // Applied to the screen only when saved, like everything else here.
    if (includeLanguage && profile.language) setLanguage(profile.language);
  };

  const applyPreset = (code: string) => {
    setDirty(true);
    const preset = CURRENCY_PRESETS.find((p) => p.code === code);
    if (!preset) return;
    applyRegionProfile(
      {
        country: preset.country,
        currencyCode: preset.code,
        currencySymbol: preset.symbol,
        locale: preset.locale,
        timezone: preset.timezone,
        dateFormat: preset.dateFormat,
        taxLabel: preset.taxLabel,
        taxRatePct: preset.taxRatePct,
        language: preset.language,
      },
      preset.code === "IRR",
    );
  };

  const handleDetectRegion = () => {
    const detected = detectLocalRegion();
    if (!detected) {
      toast({
        title: say("Region not recognized automatically"),
        description: say("Select your country from the dropdown or choose a quick regional preset."),
      });
      return;
    }
    setDirty(true);
    applyRegionProfile(detected, false);
    toast({
      title: say("Detected region: {country}", { country: detected.country }),
      description: `${detected.currencyCode} : ${detected.timezone} : ${detected.taxLabel} (${detected.taxRatePct}%)`,
    });
  };

  useLeaveGuard(dirty, t("formDiscard"));

  if (isLoading || !operator) return <Page><SkeletonRows rows={6} /></Page>;
  if (isError || !data) return <Page><ErrorState onRetry={() => refetch()} /></Page>;

  const canEdit = Boolean(operator?.permissions?.canManageSettings);

  if (!canEdit) {
    return (
      <Page>
        <PageHeader
          eyebrow={t("settingsEyebrow")}
          title={t("settingsAdminBlockedTitle")}
          desc={t("settingsAdminBlockedDesc", { role: tEnum(operator?.user.role) })}
        />
        <div className="max-w-xl rounded border border-destructive/30 bg-destructive/5 p-6 space-y-4">
          <div className="flex items-start gap-3 text-sm text-destructive">
            <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
            <span>{t("settingsAdminBlockedDesc", { role: tEnum(operator?.user.role) })}</span>
          </div>
          <Field label={t("settingsMyLanguage")} hint={t("settingsMyLanguageHint")}>
            <select className="inp" value={lang} onChange={(e) => setLang(e.target.value)} data-testid="select-my-language">
              {availableLanguages.map((opt) => <option key={opt.code} value={opt.code} lang={opt.code}>{opt.nativeLabel}</option>)}
            </select>
          </Field>
          <Link href="/">
            <Button variant="outline" size="sm">
              {t("settingsAdminBlockedAction")}
            </Button>
          </Link>
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        eyebrow={t("settingsEyebrow")}
        title={t("settingsTitle")}
        desc={t("settingsDesc")}
      />

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Panel title={t("settingsPanelTitle")} eyebrow={t("settingsPanelEyebrow")}>
          <form
            className="space-y-4 p-5"
            onChange={() => setDirty(true)}
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate({
                data: {
                  revision: loaded,
                  organizationName: organizationName.trim(),
                  language,
                  regionCountry,
                  currencyCode: currencyCode.trim().toUpperCase(),
                  currencySymbol: currencySymbol.trim(),
                  locale: locale.trim(),
                  timezone: timezone.trim(),
                  dateFormat: dateFormat.trim(),
                  taxLabel: taxLabel.trim(),
                  taxRatePct: Number(taxRatePct) || 0,
                  publicPortalTitle: publicPortalTitle.trim(),
                  publicPortalDescription: publicPortalDescription.trim(),
                  publicBaseUrl: publicBaseUrl.trim() || null,
                },
              });
            }}
          >
            {stale && (
              <div role="alert" className="space-y-2 rounded border border-destructive/40 bg-destructive/5 p-3 text-sm">
                <p>{t("conflictTitle")}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => void refetch().then(() => { setDirty(false); setStale(false); })}>
                  {t("conflictReload")}
                </Button>
              </div>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              <Field label={t("settingsOrgName")}>
                <input className="inp" required value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} disabled={!canEdit} data-testid="input-settings-org" />
              </Field>
              <Field label={t("settingsLanguage")} hint={t("settingsLanguageHint")}>
                <select
                  className="inp"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  disabled={!canEdit}
                  data-testid="select-settings-language"
                >
                  {availableLanguages.map((opt) => (
                    <option key={opt.code} value={opt.code} lang={opt.code}>
                      {opt.nativeLabel} ({opt.label}){opt.dir === "rtl" ? " - RTL" : ""}{opt.isCustom ? say(" (Custom)") : ""}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <Field label={`${t("settingsCountry")} (${ALL_COUNTRIES.length})`}>
                <select
                  className="inp"
                  value={regionCountry}
                  onChange={(e) => setRegionCountry(e.target.value)}
                  disabled={!canEdit}
                  data-testid="select-settings-country"
                >
                  <option value="">{t("wizNotSpecified")}</option>
                  {countriesByName(ALL_COUNTRIES).map((country) => (
                    <option key={country.value} value={country.value}>
                      {country.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("settingsTimezone")}>
                <input list="timezone-list" className="inp font-mono text-xs" dir="ltr" required value={timezone} onChange={(e) => setTimezone(e.target.value)} disabled={!canEdit} data-testid="input-settings-timezone" />
              </Field>
              <datalist id="timezone-list">{Intl.supportedValuesOf("timeZone").map((zone) => <option key={zone} value={zone} />)}</datalist>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <Field
                label={`${t("settingsCurrency")} (${ALL_CURRENCIES.length})`}
                hint={currencyLocked ? say("Locked to {currencyCode} while collection records exist", { currencyCode: currencyCode }) : undefined}
              >
                <select
                  className="inp font-mono text-xs"
                  dir="ltr"
                  value={currencyCode}
                  onChange={(e) => {
                    const next = e.target.value;
                    setCurrencyCode(next);
                    const found = ALL_CURRENCIES.find((c) => c.code === next);
                    if (found) setCurrencySymbol(found.symbol);
                  }}
                  disabled={!canEdit || currencyLocked}
                  data-testid="select-settings-currency"
                >
                  {!currencyCode&&<option value="">{say("Not configured")}</option>}
                  {unavailableCurrency(currencyCode) && <option value={currencyCode} disabled>{say("{currencyCode} (unavailable)", { currencyCode: currencyCode })}</option>}
                  {ALL_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} - {currencyName(c.code, c.name)} ({c.symbol})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("settingsCurrencySymbol")}>
                <input className="inp font-mono" dir="ltr" required value={currencySymbol} onChange={(e) => setCurrencySymbol(e.target.value)} disabled={!canEdit || currencyLocked} />
              </Field>
              <Field label={t("settingsLocale")}>
                <select
                  className="inp text-xs"
                  value={locale}
                  onChange={(e) => setLocale(e.target.value)}
                  disabled={!canEdit}
                  data-testid="select-settings-locale"
                >
                  {!NUMBER_FORMAT_OPTIONS.some((o) => o.value === locale) && <option value={locale}>{locale}</option>}
                  {NUMBER_FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <Field label={t("settingsDateFormat")}>
                <select className="inp text-xs" value={dateFormat} onChange={(e) => setDateFormat(e.target.value)} disabled={!canEdit} data-testid="select-settings-date-format">
                  <option value="d MMM yyyy">{say("17 Dec 2026 (Intl)")}</option>
                  <option value="jalali">{say("۲۷ آذر ۱۴۰۵ (Shamsi)")}</option>
                  <option value="jalali-numeric">{say("۱۴۰۵/۰۹/۲۷ (Shamsi)")}</option>
                  <option value="dd/MM/yyyy">{say("17/12/2026 (EU)")}</option>
                  <option value="MMM d, yyyy">{say("Dec 17, 2026 (US)")}</option>
                  <option value="yyyy-MM-dd">{say("2026-12-17 (ISO)")}</option>
                  <option value="dd.MM.yyyy">{say("17.12.2026 (DE/CH)")}</option>
                </select>
              </Field>
              <Field label={t("settingsTaxLabel")}>
                <input className="inp" value={taxLabel} onChange={(e) => setTaxLabel(e.target.value)} disabled={!canEdit} />
              </Field>
              <Field label={t("settingsTaxRate")}>
                <input className="inp font-mono" dir="ltr" type="number" required step="0.1" min="0" max="100" value={taxRatePct} onChange={(e) => setTaxRatePct(e.target.value)} disabled={!canEdit} />
              </Field>
            </div>

            <div className="ledger-rule my-4" />

            <Field label={t("settingsPortalTitle")}>
              <input className="inp" value={publicPortalTitle} onChange={(e) => setPublicPortalTitle(e.target.value)} disabled={!canEdit} />
            </Field>
            <Field label={t("settingsPortalDesc")}>
              <textarea className="inp" rows={2} value={publicPortalDescription} onChange={(e) => setPublicPortalDescription(e.target.value)} disabled={!canEdit} />
            </Field>
            <Field label={t("settingsPublicBaseUrl")} hint={t("settingsPublicBaseUrlHint")}>
              <input className="inp font-mono text-xs" dir="ltr" value={publicBaseUrl} onChange={(e) => setPublicBaseUrl(e.target.value)} placeholder="https://collection.example.org" disabled={!canEdit} />
            </Field>

            {dirty && (
              <div role="status" className="flex flex-wrap items-center gap-2 text-sm" data-testid="text-settings-unsaved">
                <span>{t("settingsUnsaved")}</span>
                <Button type="button" size="sm" variant="ghost" onClick={() => { setDirty(false); setStale(false); }}>{t("settingsDiscard")}</Button>
              </div>
            )}

            <Button type="submit" disabled={!canEdit || save.isPending} data-testid="button-save-settings">
              {save.isPending ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Save className="me-2 h-4 w-4" />}
              {t("settingsSave")}
            </Button>
          </form>
          {operator.user.role==="super_admin" && <CurrencyRepair/>}
        </Panel>

        <div className="space-y-5">
          <Panel title={t("settingsPresetsTitle")} eyebrow={t("settingsPresetsEyebrow")}>
            <div className="space-y-2 p-5">
              <p className="mb-3 text-xs text-muted-foreground">
                {t("settingsPresetsHint")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mb-2 w-full justify-center"
                disabled={!canEdit}
                onClick={handleDetectRegion}
                data-testid="button-detect-region"
              >
                <Compass className="me-1.5 h-3.5 w-3.5 text-accent" />{say("Auto-detect my region & timezone")}</Button>
              {CURRENCY_PRESETS.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => applyPreset(p.code)}
                  data-testid={`button-preset-${p.code}`}
                  className={`flex w-full items-center justify-between rounded border px-3.5 py-2.5 text-start transition-colors ${
                    currencyCode === p.code
                      ? "border-accent bg-accent/10"
                      : "border-border bg-background/60 hover:border-accent/50"
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Globe className="h-3.5 w-3.5 text-accent" />
                      {p.country}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted-foreground" dir="ltr">
                      {p.timezone} : {p.taxLabel} ({p.taxRatePct}%)
                    </div>
                  </div>
                  <span className="font-mono text-sm font-semibold text-primary">{p.code}</span>
                </button>
              ))}
            </div>
          </Panel>
        </div>
      </div>

      <TranslationEditor canEdit={canEdit} />
    </Page>
  );
}
