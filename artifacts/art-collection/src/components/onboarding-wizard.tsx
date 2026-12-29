import { say } from "@/lib/i18n/phrase";
import {CurrencyRepair} from "@/features/currency/repair";
import {ALL_CURRENCIES} from "@/lib/geo-data";
import { RegionStep, type RegionValues } from "@/components/onboarding/region-step";
import { useState } from "react";
import { Building2, CheckCircle2, MapPin, ShieldCheck, Users, Plus, Trash2, ArrowRight, ArrowLeft, Loader2, ShieldAlert } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/kit";
import { Mark } from "@/components/brand-mark";
import { getCsrfToken } from "@/components/auth-gate";
import { useAppRuntime } from "@/lib/settings-context";
import { ReadinessStep } from "@/components/onboarding/readiness-step";
import { RecoveryStep } from "@/components/onboarding/recovery-step";
import { USER_ROLES } from "@/components/users/roles";
import { useLeaveGuard } from "@/lib/use-leave-guard";

interface StarterLocation {
  name: string;
  code: string;
  locationType: "storage_vault" | "gallery" | "conservation_lab" | "transit" | "offsite";
  building: string;
  room: string;
  climateControlled: boolean;
}

interface StarterStaff {
  fullName: string;
  email: string;
  role: "registrar" | "curator" | "conservator" | "viewer";
  temporaryPassword: string;
}

export function OnboardingWizard({
  initialSymbol,currencyLocked,initialCurrency,
  initialOrgName,
  onComplete,
}: {
  initialCurrency: string;initialSymbol:string;currencyLocked:boolean;
  initialOrgName?: string;
  onComplete: () => void;
}) {
  const { t, tEnum, tError } = useAppRuntime();
  const qc = useQueryClient();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [saved, setSaved] = useState(false);

  // Step 1: Institution and region. Nothing about a place is assumed.
  const [region, setRegion] = useState<RegionValues>({
    organizationName: initialOrgName || "",
    institutionType: "museum",
    currencyCode: initialCurrency,
    regionCountry: "",
    timezone: "UTC",
    locale: "en",
    taxLabel: "Tax",
    taxRatePct: "0",
    publicPortalTitle: "",
    publicBaseUrl: "",
  });
  const { organizationName, institutionType, currencyCode, regionCountry, timezone, locale, taxLabel, taxRatePct, publicPortalTitle, publicBaseUrl } = region;

  // Step 2: Initial Storage & Gallery Locations
  // One empty room to fill in. Names and buildings are never made up for the institution.
  const [locations, setLocations] = useState<StarterLocation[]>([
    { name: "", code: "STR-01", locationType: "storage_vault", building: "", room: "", climateControlled: true },
  ]);

  // Step 3: Optional Second Staff Member (for two-person approvals)
  const [staff, setStaff] = useState<StarterStaff[]>([]);
  const [newStaffName, setNewStaffName] = useState("");
  const [newStaffEmail, setNewStaffEmail] = useState("");
  const [newStaffRole, setNewStaffRole] = useState<StarterStaff["role"]>("registrar");
  const [newStaffPassword, setNewStaffPassword] = useState("");

  // Step 4: Optional Initial Insurance & Emergency Readiness
  const [polNumber, setPolNumber] = useState("");
  const [polInsurer, setPolInsurer] = useState("");
  const [polAmount, setPolAmount] = useState("");
  const [polStart, setPolStart] = useState("");
  const [polEnd, setPolEnd] = useState("");

  const [emCode, setEmCode] = useState("");
  const [emTitle, setEmTitle] = useState("");
  const [emRisk, setEmRisk] = useState("");
  const [emSalvage, setEmSalvage] = useState("");

  // What setup filled in by itself is not work that leaving would lose.
  const [filledIn] = useState(() => JSON.stringify([region, locations]));
  const typed = JSON.stringify([region, locations]) !== filledIn || staff.length > 0 ||
    Boolean(newStaffName || newStaffEmail || polNumber || polInsurer || polAmount || emCode || emTitle || emRisk || emSalvage);
  useLeaveGuard(typed && !submitting && !saved, t("formDiscard"));

  function addLocationRow() {
    setLocations((prev) => [
      ...prev,
      { name: "", code: `LOC-0${prev.length + 1}`, locationType: "storage_vault", building: "", room: "", climateControlled: true },
    ]);
  }

  function updateLocation(idx: number, patch: Partial<StarterLocation>) {
    setLocations((prev) => prev.map((loc, i) => (i === idx ? { ...loc, ...patch } : loc)));
  }

  function removeLocation(idx: number) {
    setLocations((prev) => prev.filter((_, i) => i !== idx));
  }

  function addStaffMember() {
    setError(null);
    if (!newStaffName.trim() || !newStaffEmail.trim() || newStaffPassword.length < 12) {
      setError(say("Enter a full name, valid email, and temporary password (minimum 12 characters)."));
      return;
    }
    setStaff((prev) => [
      ...prev,
      {
        fullName: newStaffName.trim(),
        email: newStaffEmail.trim(),
        role: newStaffRole,
        temporaryPassword: newStaffPassword,
      },
    ]);
    setNewStaffName("");
    setNewStaffEmail("");
    setNewStaffPassword("");
  }

  function validateStep(currentStep: number): boolean {
    setError(null);
    if (currentStep === 1) {
      if (!termsAccepted) {
        setError(say("Please review and accept the Elastic License 2.0 and Terms & Disclaimer to continue."));
        return false;
      }
      if (organizationName.trim().length < 2) {
        setError(say("Please enter your institution or collection name."));
        return false;
      }
      if (!currencyCode) {
        setError(t("wizSelectCurrency"));
        return false;
      }
      return true;
    }
    if (currentStep === 2) {
      const valid = locations.filter((l) => l.name.trim() && l.code.trim());
      if (valid.length === 0) {
        setError(say("Add at least one storage or gallery location so objects can be received and tracked."));
        return false;
      }
      return true;
    }
    // Nothing typed is dropped without saying so.
    if (currentStep === 3 && (newStaffName.trim() || newStaffEmail.trim() || newStaffPassword)) {
      setError(t("wizStaffNotAdded"));
      return false;
    }
    if (currentStep === 4) {
      const policy = [polNumber, polInsurer, polAmount, polStart, polEnd].map((v) => v.trim());
      if (policy.some(Boolean) && !policy.every(Boolean)) {
        setError(t("wizPolicyIncomplete"));
        return false;
      }
      const plan = [emCode, emTitle, emRisk, emSalvage].map((v) => v.trim());
      if (plan.some(Boolean) && !plan.every(Boolean)) {
        setError(t("wizEmergencyIncomplete"));
        return false;
      }
    }
    return true;
  }

  async function handleFinish() {
    if (![1, 2, 3, 4].every(validateStep)) return;
    setError(null);
    setSubmitting(true);
    try {
      const base = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
      const payload = {
        organizationName: organizationName.trim(),
        institutionType,
        regionCountry: regionCountry.trim(),
        currencyCode,
        currencySymbol: currencyCode === initialCurrency && initialSymbol ? initialSymbol : (ALL_CURRENCIES.find((c) => c.code === currencyCode)?.symbol ?? currencyCode),
        timezone: timezone.trim(),
        locale: locale.trim(),
        taxLabel: taxLabel.trim(),
        taxRatePct: Number(taxRatePct) || 0,
        publicPortalTitle: publicPortalTitle.trim() || `${organizationName.trim()} Public Collection`,
        publicBaseUrl: publicBaseUrl.trim() || null,
        locations: locations
          .filter((l) => l.name.trim() && l.code.trim())
          .map((l) => ({
            ...l,
            name: l.name.trim(),
            code: l.code.trim().toUpperCase(),
            building: l.building.trim() || null,
            room: l.room.trim() || null,
          })),
        staff,
        insurancePolicy:
          polNumber.trim() && polInsurer.trim() && polAmount.trim()
            ? (() => {
                const trimmed = polAmount.trim();
                if (!/^\d{1,14}(\.\d{1,4})?$/.test(trimmed) || /^0+(\.0+)?$/.test(trimmed)) {
                  throw new Error(say("Insurance coverage amount must be a positive decimal with up to 14 integer digits and 4 decimal places (no exponent notation)."));
                }
                return {
                  policyNumber: polNumber.trim(),
                  insurerName: polInsurer.trim(),
                  coverageAmount: trimmed,
                  startDate: polStart,
                  endDate: polEnd,
                };
              })()
            : null,
        emergencyPlan:
          emCode.trim() && emTitle.trim() && emRisk.trim() && emSalvage.trim()
            ? {
                planCode: emCode.trim(),
                title: emTitle.trim(),
                riskAssessmentSummary: emRisk.trim(),
                salvageInstructions: emSalvage.trim(),
              }
            : null,
      };

      const res = await fetch(`${base}/api/onboarding/complete`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCsrfToken(),
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      if (!res.ok) {
        setError(tError(json, json.error || t("serverNoResponse")));
        return;
      }
      setSaved(true);
    } catch {
      setError(t("serverNoResponse"));
    } finally {
      setSubmitting(false);
    }
  }

  const steps = [
    { id: 1 as const, label: t("wizStep1Title"), icon: Building2 },
    { id: 2 as const, label: t("wizStep2Title"), icon: MapPin },
    { id: 3 as const, label: t("wizStep3Title"), icon: Users },
    { id: 4 as const, label: t("wizStep4Title"), icon: ShieldCheck },
  ];

  // Nothing else is refreshed until this is done, so the step is not lost.
  if (saved) return <RecoveryStep onDone={() => { void qc.invalidateQueries(); onComplete(); }} />;

  return (
    <div className="min-h-[100dvh] bg-background">
      <div className="mx-auto max-w-4xl px-6 py-10">
        <div className="mb-8 flex items-center justify-between gap-4 border-b border-border pb-6">
          <div className="flex items-center gap-3">
            <Mark className="h-9 w-9" />
            <div>
              <div className="eyebrow">{t("wizEyebrow")}</div>
              <h1 className="font-serif text-2xl font-medium">{t("wizTitle")}</h1>
            </div>
          </div>
          <div className="font-mono text-xs text-muted-foreground">{t("wizStepProgress", { current: step, total: 4 })}</div>
        </div>

        {currencyLocked&&<CurrencyRepair/>}
        <div className="mb-8 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {steps.map((s) => {
            const active = s.id === step;
            const done = s.id < step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => s.id < step && setStep(s.id)}
                className={`flex items-center gap-2 rounded border px-3 py-2 text-start text-xs transition-colors ${
                  active
                    ? "border-primary bg-primary/5 font-medium text-foreground"
                    : done
                      ? "border-border bg-muted/40 text-foreground"
                      : "border-border/60 text-muted-foreground"
                }`}
              >
                {done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /> : <s.icon className="h-4 w-4 shrink-0" />}
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>

        <div className="rounded-lg border border-border bg-card p-6 shadow-sm">
          {step === 1 && (
            <RegionStep
              values={region}
              onChange={(patch) => setRegion((old) => ({ ...old, ...patch }))}
              currencyLocked={currencyLocked}
              termsAccepted={termsAccepted}
              onTermsChange={setTermsAccepted}
            />
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-serif text-xl font-medium">{t("wizStep2Title")}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("locDesc")}
                  </p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={addLocationRow}>
                  <Plus className="me-1.5 h-3.5 w-3.5" /> {t("wizAddLocation")}
                </Button>
              </div>
              <div className="space-y-3">
                {locations.map((loc, idx) => (
                  <div key={idx} className="grid items-end gap-2 rounded border border-border p-3 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <label className="text-[11px] text-muted-foreground">{t("wizLocName")} *</label>
                      <input className="inp mt-1" value={loc.name} onChange={(e) => updateLocation(idx, { name: e.target.value })} />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] text-muted-foreground">{t("wizLocCode")} *</label>
                      <input className="inp mt-1 font-mono text-xs" dir="ltr" value={loc.code} onChange={(e) => updateLocation(idx, { code: e.target.value })} placeholder="STR-01" />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] text-muted-foreground">{t("wizLocType")}</label>
                      <select className="inp mt-1" value={loc.locationType} onChange={(e) => updateLocation(idx, { locationType: e.target.value as StarterLocation["locationType"] })}>
                        <option value="storage_vault">{tEnum("storage_vault")}</option>
                        <option value="gallery">{tEnum("gallery")}</option>
                        <option value="conservation_lab">{tEnum("conservation_lab")}</option>
                        <option value="offsite">{tEnum("offsite")}</option>
                        <option value="transit">{tEnum("transit")}</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] text-muted-foreground">{t("wizLocBuilding")}</label>
                      <input className="inp mt-1" value={loc.building} onChange={(e) => updateLocation(idx, { building: e.target.value })} />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] text-muted-foreground">{t("wizLocRoom")}</label>
                      <input className="inp mt-1" value={loc.room} onChange={(e) => updateLocation(idx, { room: e.target.value })} />
                    </div>
                    <div className="flex justify-end sm:col-span-1">
                      <Button type="button" size="icon" variant="ghost" onClick={() => removeLocation(idx)} disabled={locations.length <= 1}>
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h2 className="font-serif text-xl font-medium">{t("wizStep3Title")}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("usrDesc")}
                </p>
              </div>
              <div className="grid gap-3 rounded border border-border p-4 sm:grid-cols-2">
                <Field label={t("usrFullName")}>
                  <input className="inp" value={newStaffName} onChange={(e) => setNewStaffName(e.target.value)} />
                </Field>
                <Field label={t("usrEmail")}>
                  <input className="inp" dir="ltr" type="email" value={newStaffEmail} onChange={(e) => setNewStaffEmail(e.target.value)} placeholder={say("name@example.org")} />
                </Field>
                <Field label={t("usrRole")}>
                  <select className="inp" value={newStaffRole} onChange={(e) => setNewStaffRole(e.target.value as StarterStaff["role"])}>
                    <option value="registrar">{tEnum("registrar")}</option>
                    <option value="curator">{tEnum("curator")}</option>
                    <option value="conservator">{tEnum("conservator")}</option>
                    <option value="viewer">{tEnum("viewer")}</option>
                  </select>
                </Field>
                <Field label={t("wizTempPassword")}>
                  <div className="flex gap-2">
                    <input className="inp flex-1" dir="ltr" type="password" value={newStaffPassword} onChange={(e) => setNewStaffPassword(e.target.value)} />
                    <Button type="button" variant="outline" onClick={addStaffMember}>
                      <Plus className="me-1 h-3.5 w-3.5" /> {t("wizAddStaff")}
                    </Button>
                  </div>
                </Field>
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  {t(USER_ROLES.find((r) => r.value === newStaffRole)!.descKey)} {t("wizTempPasswordHint")}
                </p>
              </div>
              {staff.length > 0 ? (
                <div className="divide-y divide-border rounded border border-border text-sm">
                  {staff.map((m, i) => (
                    <div key={i} className="flex items-center justify-between px-4 py-2.5">
                      <div>
                        <span className="font-medium">{m.fullName}</span>{" "}
                        <span className="font-mono text-xs text-muted-foreground" dir="ltr">({m.email})</span> ·{" "}
                        <span className="text-xs">{tEnum(m.role)}</span>
                      </div>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setStaff((prev) => prev.filter((_, idx) => idx !== i))}>
                        {t("wizRemoveLocation")}
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">{t("none")}</p>
              )}
            </div>
          )}

          {step === 4 && <ReadinessStep values={{ polNumber, polInsurer, polAmount, polStart, polEnd, emCode, emTitle, emRisk, emSalvage }} set={{ setPolNumber, setPolInsurer, setPolAmount, setPolStart, setPolEnd, setEmCode, setEmTitle, setEmRisk, setEmSalvage }} currencyCode={currencyCode} />}

          {error && (
            <div role="alert" className="mt-5 flex gap-2.5 rounded border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))} disabled={step === 1 || submitting}>
              <ArrowLeft className="me-1.5 h-4 w-4 rtl:rotate-180" /> {t("back")}
            </Button>
            {step < 4 ? (
              <Button
                type="button"
                onClick={() => {
                  if (validateStep(step)) setStep((s) => (s + 1) as 1 | 2 | 3 | 4);
                }}
              >
                {t("next")} <ArrowRight className="ms-1.5 h-4 w-4 rtl:rotate-180" />
              </Button>
            ) : (
              <Button type="button" className="h-auto min-h-11 whitespace-normal" onClick={handleFinish} disabled={submitting}>
                {submitting ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="me-2 h-4 w-4" />}
                {submitting ? t("wizCompleting") : t("wizCompleteBtn")}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
