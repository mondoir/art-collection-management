import { countriesByName, currencyName } from "@/lib/i18n/place-names";
import { Field } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { TermsAgreementBox } from "@/components/terms-agreement-box";
import { useAppRuntime } from "@/lib/settings-context";
import { ALL_COUNTRIES, ALL_CURRENCIES, unavailableCurrency } from "@/lib/geo-data";
import { NUMBER_FORMAT_OPTIONS } from "@/lib/region-defaults";

export const INSTITUTION_TYPES = ["museum", "foundation", "gallery", "private_collection", "university_archive", "corporate"] as const;
export type InstitutionType = (typeof INSTITUTION_TYPES)[number];

export interface RegionValues {
  organizationName: string;
  institutionType: InstitutionType;
  currencyCode: string;
  regionCountry: string;
  timezone: string;
  locale: string;
  taxLabel: string;
  taxRatePct: string;
  publicPortalTitle: string;
  publicBaseUrl: string;
}

const timeZones = () => {
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return ["UTC", ...supported.filter((zone) => zone !== "UTC")];
};

/** Every value is chosen on its own. Changing one never changes another. */
export function RegionStep({
  values,
  onChange,
  currencyLocked,
  termsAccepted,
  onTermsChange,
}: {
  values: RegionValues;
  onChange: (patch: Partial<RegionValues>) => void;
  currencyLocked: boolean;
  termsAccepted: boolean;
  onTermsChange: (accepted: boolean) => void;
}) {
  const { t, tEnum } = useAppRuntime();
  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-serif text-xl font-medium">{t("wizStep1Title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("wizSubtitle")}</p>
      </div>
      <TermsAgreementBox accepted={termsAccepted} onAcceptedChange={onTermsChange} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`${t("wizInstName")} *`}>
          <input className="inp" value={values.organizationName} onChange={(e) => onChange({ organizationName: e.target.value })} data-testid="input-wiz-organisation" />
        </Field>
        <Field label={t("wizInstType")}>
          <select className="inp" value={values.institutionType} onChange={(e) => onChange({ institutionType: e.target.value as InstitutionType })}>
            {INSTITUTION_TYPES.map((type) => (
              <option key={type} value={type}>{tEnum(type)}</option>
            ))}
          </select>
        </Field>
        <Field label={`${t("settingsCurrency")} *`}>
          <select className="inp font-mono text-xs" dir="ltr" disabled={currencyLocked} value={values.currencyCode} onChange={(e) => onChange({ currencyCode: e.target.value })} data-testid="select-wiz-currency">
            <option value="">{t("wizSelectCurrency")}</option>
            {unavailableCurrency(values.currencyCode) && <option value={values.currencyCode} disabled>{values.currencyCode}</option>}
            {ALL_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>{c.code} {currencyName(c.code, c.name)}</option>
            ))}
          </select>
        </Field>
        <Field label={t("settingsCountry")}>
          <select className="inp" value={values.regionCountry} onChange={(e) => onChange({ regionCountry: e.target.value })} data-testid="select-wiz-country">
            <option value="">{t("wizNotSpecified")}</option>
            {countriesByName(ALL_COUNTRIES).map((country) => (
              <option key={country.value} value={country.value}>{country.label}</option>
            ))}
          </select>
        </Field>
        <Field label={t("settingsTimezone")}>
          <input className="inp font-mono text-xs" dir="ltr" list="wiz-time-zones" value={values.timezone} onChange={(e) => onChange({ timezone: e.target.value })} data-testid="input-wiz-timezone" />
          <datalist id="wiz-time-zones">
            {timeZones().map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          <Button type="button" variant="link" className="h-auto px-0 py-1 text-xs" onClick={() => onChange({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" })}>
            {t("wizDeviceZone")}
          </Button>
        </Field>
        <Field label={t("settingsLocale")}>
          <select className="inp text-xs" value={values.locale} onChange={(e) => onChange({ locale: e.target.value })} data-testid="select-wiz-locale">
            {NUMBER_FORMAT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </Field>
        <Field label={t("settingsTaxLabel")}>
          <input className="inp" value={values.taxLabel} onChange={(e) => onChange({ taxLabel: e.target.value })} data-testid="input-wiz-tax-label" />
        </Field>
        <Field label={t("settingsTaxRate")}>
          <input className="inp font-mono" dir="ltr" type="number" min="0" max="100" step="0.1" value={values.taxRatePct} onChange={(e) => onChange({ taxRatePct: e.target.value })} data-testid="input-wiz-tax-rate" />
        </Field>
        <Field label={`${t("settingsPortalTitle")} (${t("optional")})`}>
          <input className="inp" value={values.publicPortalTitle} onChange={(e) => onChange({ publicPortalTitle: e.target.value })} />
        </Field>
        <Field label={`${t("settingsPublicBaseUrl")} (${t("optional")})`}>
          <input className="inp font-mono text-xs" dir="ltr" value={values.publicBaseUrl} onChange={(e) => onChange({ publicBaseUrl: e.target.value })} placeholder="https://collection.example.org" />
        </Field>
      </div>
    </div>
  );
}
