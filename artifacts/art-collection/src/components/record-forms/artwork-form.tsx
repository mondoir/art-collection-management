import { useClassifications } from "@/lib/use-classifications";
import { say } from "@/lib/i18n/phrase";
import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { getArtwork, useCreateArtwork, useUpdateArtwork, useGetNextAccessionNumber, type Artwork, type ArtworkInput } from "@workspace/api-client-react";
import { Field, Options } from "@/components/kit";
import { useAppRuntime } from "@/lib/settings-context";
import { useRefresh } from "@/lib/use-refresh";
import { ALL_CURRENCIES, unavailableCurrency } from "@/lib/geo-data";
import { n, num, ARTWORK_STATUSES, GRADES, LEGAL } from "@/lib/format";
import { isStale, rebaseDraft, type Conflict } from "@/lib/rebase-draft";
import { ConflictNotice } from "@/components/record-forms/conflict-notice";
import { FormDialog, LocationSelect, useDone, useFS, type DP } from "@/components/record-forms/shared";

// These change through their own procedures, and the server refuses an edit that
// would change them, so an edit does not send them at all.
const editable = ({ accessionNumber: _n, currentLocationId: _l, status: _s, legalStatus: _g, inventoryVerified: _v, ...rest }: Record<string, unknown>) => rest;

export function ArtworkForm({
  open, onOpenChange, artwork, onCreated, defaultStatus, defaultInventoryVerified, defaultLocationId,
}: DP & {
  artwork?: Artwork; onCreated?: (id: number) => void; defaultStatus?: string; defaultInventoryVerified?: boolean; defaultLocationId?: number;
}) {
  // The record as it was when editing began. A later refetch must not move it
  // underneath the person typing.
  const [a, setOpened] = useState(artwork);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const { settings, operator, t } = useAppRuntime();
  const canEditValuation = Boolean(operator?.permissions?.canViewValuations);
  const canEditCondition = Boolean(operator?.permissions?.canLogCondition);
  const nextAcc = useGetNextAccessionNumber({ query: { enabled: !a && open, staleTime: 0, gcTime: 0, refetchOnMount: "always" } });

  const valuesOf = (a: Artwork | undefined) => ({
    accessionNumber: a?.accessionNumber ?? "", title: a?.title ?? "", artistMaker: a?.artistMaker ?? "", creationDate: a?.creationDate ?? "",
    periodCulture: a?.periodCulture ?? "", classification: a?.classification ?? "painting", mediumMaterials: a?.mediumMaterials ?? "",
    dimensions: a?.dimensions ?? "", weightKg: a?.weightKg?.toString() ?? "", inscriptionsMarks: a?.inscriptionsMarks ?? "",
    briefDescription: a?.briefDescription ?? "", curatorialNotes: a?.curatorialNotes ?? "", provenance: a?.provenance ?? "",
    creditLine: a?.creditLine ?? "", acquisitionMethod: a?.acquisitionMethod ?? "", acquisitionDate: a?.acquisitionDate?.slice(0, 10) ?? "",
    acquisitionSource: a?.acquisitionSource ?? "", legalStatus: a?.legalStatus ?? "permanent_collection", status: a?.status ?? defaultStatus ?? "in_storage",
    conditionGrade: a?.conditionGrade ?? "good", normalLocationId: a?.normalLocationId?.toString() ?? defaultLocationId?.toString() ?? "",
    currentLocationId: a?.currentLocationId?.toString() ?? defaultLocationId?.toString() ?? "",
    valuationAed: a?.valuationAed?.toString() ?? "", valuationCurrency: a?.valuationCurrency ?? settings?.currencyCode ?? "", insurancePolicyRef: a?.insurancePolicyRef ?? "", imageUrl: a?.imageUrl ?? "",
    inventoryVerified: (a ? a.inventoryVerified : (defaultInventoryVerified ?? false)) ? "yes" : "no",
    retrospectiveReason: "",
  });
  const { f, setF, bind } = useFS(valuesOf(a));
  // Asked only when the currency changes and the figure does not.
  const [sameFigure, setSameFigure] = useState("");
  const asksSameFigure = !!a?.valuationAed && f.valuationCurrency !== a.valuationCurrency && Number(f.valuationAed || NaN) === Number(a.valuationAed);

  useEffect(() => {
    if (!a && nextAcc.data?.accessionNumber && !f.accessionNumber) {
      setF((p) => ({ ...p, accessionNumber: nextAcc.data!.accessionNumber }));
    }
  }, [a, nextAcc.data?.accessionNumber, f.accessionNumber, setF]);

  const classifications = useClassifications();
  const create = useCreateArtwork();
  const update = useUpdateArtwork();
  const refresh = useRefresh();
  const done = useDone(onOpenChange, a ? say("Object record updated") : say("Object accessioned"));
  // Someone else saved first. Take their values for untouched fields, keep what
  // was typed, and name every field where the two disagree before saving again.
  const reconcile = async (base: Artwork) => {
    try {
      const latest = await getArtwork(base.id);
      const result = rebaseDraft(valuesOf(base), f, valuesOf(latest));
      setOpened(latest);
      setF(result.draft);
      setConflicts(result.conflicts);
      refresh();
    } catch (e) {
      done.onError(e);
    }
  };
  const submit = () => {
    // MCM-073-02: Capability-aware payload policy.
    // Omit financial fields (valuationAed, valuationCurrency, insurancePolicyRef) unless operator has canViewValuations,
    // and omit conditionGrade unless operator has canLogCondition. On PATCH, omit unchanged protected fields.
    const initialVal = a?.valuationAed?.toString() ?? "";
    const initialCurr = a?.valuationCurrency ?? settings?.currencyCode ?? "";
    const initialIns = a?.insurancePolicyRef ?? "";
    const initialCond = a?.conditionGrade ?? "good";

    const valuationFields = canEditValuation
      ? (!a || f.valuationAed !== initialVal || f.valuationCurrency !== initialCurr || f.insurancePolicyRef !== initialIns)
        ? {
            valuationAed: n(f.valuationAed),
            valuationCurrency: f.valuationCurrency || settings?.currencyCode || undefined,
            insurancePolicyRef: n(f.insurancePolicyRef),
            ...(asksSameFigure && sameFigure === "yes" ? { confirmSameAmounts: true } : {}),
          }
        : {}
      : {};

    const conditionFields = canEditCondition
      ? (!a || f.conditionGrade !== initialCond)
        ? { conditionGrade: f.conditionGrade }
        : {}
      : {};

    const data: Record<string, unknown> = {
      accessionNumber: f.accessionNumber.trim() || null, title: f.title.trim(), artistMaker: f.artistMaker.trim(), creationDate: n(f.creationDate),
      periodCulture: n(f.periodCulture), classification: f.classification, mediumMaterials: f.mediumMaterials.trim(), dimensions: n(f.dimensions),
      weightKg: num(f.weightKg), inscriptionsMarks: n(f.inscriptionsMarks), briefDescription: n(f.briefDescription), curatorialNotes: n(f.curatorialNotes),
      provenance: n(f.provenance), creditLine: n(f.creditLine), acquisitionMethod: n(f.acquisitionMethod), acquisitionDate: n(f.acquisitionDate),
      acquisitionSource: n(f.acquisitionSource), legalStatus: f.legalStatus, status: f.status,
      normalLocationId: num(f.normalLocationId), currentLocationId: num(f.currentLocationId),
      imageUrl: n(f.imageUrl), inventoryVerified: f.inventoryVerified === "yes",
      ...conditionFields,
      ...valuationFields,
      ...(!a && f.retrospectiveReason.trim() ? { retrospectiveReason: f.retrospectiveReason.trim() } : {}),
    };
    if (a?.isPublished && (data.imageUrl ?? null) !== (a.imageUrl ?? null) && !window.confirm(t("pubWithdrawConfirm"))) return;
    if (a) update.mutate({ id: a.id, data: { ...editable(data), revision: a.revision } as unknown as Parameters<typeof update.mutate>[0]["data"] }, { ...done, onError: (e) => (isStale(e) ? void reconcile(a) : done.onError(e)) });
    else create.mutate({ data: data as unknown as ArtworkInput }, { ...done, onSuccess: (r) => { done.onSuccess(); onCreated?.(r.id); } });
  };
  const currency = settings?.currencyCode === "AED" ? "\u20C3" : (settings?.currencySymbol || settings?.currencyCode || say("Not configured"));
  return (
    <FormDialog wide open={open} onOpenChange={onOpenChange} eyebrow={say("Registrar : Acquisition and accessioning")} title={a ? say("Edit {accessionNumber}", { accessionNumber: a.accessionNumber }) : say("Accession a new object")}
      desc={say("Permanent collection record. Hover any (?) icon for field guidance.")} onSubmit={submit} pending={create.isPending || update.isPending} error={create.error ?? update.error} submitLabel={a ? say("Save record") : say("Accession object")}>
      {conflicts && <ConflictNotice conflicts={conflicts} />}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={say("Accession number")} help={say("Permanent, unique ID assigned when an object formally joins the collection (YYYY.N with no leading zeros). Separate from temporary Entry/Exit receipt numbers.")} hint={!a ? say("Auto-assigned sequential number") : undefined}>
          <div className="relative">
            <input placeholder={nextAcc.data?.accessionNumber ?? say("Auto-assigned")} dir="ltr" {...bind("accessionNumber")} disabled={Boolean(a)} className="inp font-mono" />
            {!a && <Sparkles className="pointer-events-none absolute end-2.5 top-2.5 h-3.5 w-3.5 text-accent" />}
          </div>
        </Field>
        <Field label={say("Title")} className="sm:col-span-2" help={say("Official title of the artwork or descriptive object name if untitled.")}><input required {...bind("title")} /></Field>
        <Field label={say("Artist / maker")} className="sm:col-span-2" help={say("Full name of the artist, workshop, or maker. Use 'Unknown' if attribution is not yet established.")}><input required {...bind("artistMaker")} /></Field>
        <Field label={say("Creation date")} help={say("Year or date range when the work was created (for example '2023' or 'c. 1972').")}><input placeholder="c. 1972" {...bind("creationDate")} /></Field>
        <Field label={say("Classification")} help={say("Primary medium category used for collection reporting and filtering.")}><select {...bind("classification")}><Options list={classifications} current={f.classification} /></select></Field>
        <Field label={say("Medium / materials")} className="sm:col-span-2" help={say("Physical materials and technique (for example 'Oil and 24k gold leaf on linen').")}><input required {...bind("mediumMaterials")} /></Field>
        <Field label={say("Period / culture")} help={say("Historical period, movement, or cultural origin (for example 'Contemporary' or 'Edo period').")}><input {...bind("periodCulture")} /></Field>
        <Field label={say("Dimensions")} help={say("Physical measurements, typically Height x Width x Depth in cm (framed or unframed).")}><input placeholder={say("120 x 90 cm")} {...bind("dimensions")} /></Field>
        <Field label={say("Weight (kg)")} help={say("Total weight in kilograms for safe art handling, hanging hardware, and crating.")}><input type="number" min={0} step="0.01" {...bind("weightKg")} /></Field>
        <fieldset disabled={Boolean(a)} title={a ? say("Changed by movements, loans, disposal and location counts.") : undefined} className="contents"><Field label={say("Status")} help={say("Current operational state of the object in the museum (On Display, In Storage, On Loan, etc.).")}><select {...bind("status")}><Options list={ARTWORK_STATUSES} current={f.status} /></select></Field></fieldset>
        {canEditCondition && (
          <Field label={say("Condition grade")} help={say("Latest overall physical state from Excellent to Critical. Updated automatically when condition reports are filed.")}><select {...bind("conditionGrade")}><Options list={GRADES} current={f.conditionGrade} /></select></Field>
        )}
        <fieldset disabled={Boolean(a)} title={a ? say("Changed by movements, loans, disposal and location counts.") : undefined} className="contents"><Field label={say("Legal status")} help={say("Ownership standing: Owned permanently, Long-term loan, Held on deposit, or Unclaimed.")}><select {...bind("legalStatus")}><Options list={LEGAL} current={f.legalStatus} /></select></Field></fieldset>
        {canEditValuation && (
          <>
            <Field label={say("Valuation ({value})", { value: f.valuationCurrency || currency })} help={say("Current recorded insurance or appraisal value. Confidential and never exposed in the public API.")}><input type="text" inputMode="decimal" placeholder="0" {...bind("valuationAed")} /></Field>
            <Field label={say("Valuation currency")} help={say("ISO 4217 currency for this artwork's valuation (e.g. USD, EUR, GBP, CHF, AED).")}><select {...bind("valuationCurrency")}>{unavailableCurrency(f.valuationCurrency) && <option value={f.valuationCurrency} disabled>{say("{valuationCurrency} (unavailable)", { valuationCurrency: f.valuationCurrency })}</option>}{ALL_CURRENCIES.map(({code:c}) => <option key={c} value={c}>{c}</option>)}</select></Field>
            {asksSameFigure && <Field label={say("If the currency changes")}><select className="inp" data-testid="select-same-figure" value={sameFigure} onChange={(e) => setSameFigure(e.target.value)}><option value="">{say("The amounts are entered in the new currency")}</option><option value="yes">{say("The same figures apply in the new currency")}</option></select></Field>}
          </>
        )}
        <Field label={say("Normal location")} help={say("The object's permanent home vault or gallery when not temporarily moved for exhibitions or conservation.")}><LocationSelect blank={say("Unassigned")} value={f.normalLocationId} onChange={(v) => setF((p) => ({ ...p, normalLocationId: v }))} /></Field>
        <fieldset disabled={Boolean(a)} title={a ? say("Changed by movements, loans, disposal and location counts.") : undefined} className="contents"><Field label={say("Current location")} help={say("Where the object is physically located right now. Updated automatically whenever a movement is logged.")}><LocationSelect blank={say("Unassigned")} value={f.currentLocationId} onChange={(v) => setF((p) => ({ ...p, currentLocationId: v }))} /></Field></fieldset>
        {canEditValuation && (
          <Field label={say("Insurance policy ref")} help={say("Insurer policy or certificate number covering this artwork.")}><input {...bind("insurancePolicyRef")} /></Field>
        )}
        <Field label={say("Acquisition method")} help={say("How title was acquired (Purchase, Gift, Bequest, Commission, Transfer).")}><input placeholder={say("Purchase, gift, bequest")} {...bind("acquisitionMethod")} /></Field>
        <Field label={say("Acquisition date")} help={say("Date legal ownership transferred to the institution.")}><input type="date" {...bind("acquisitionDate")} /></Field>
        <Field label={say("Acquisition source")} help={say("Gallery, donor, estate, or auction house from which the object was acquired.")}><input {...bind("acquisitionSource")} /></Field>
        <Field label={say("Credit line")} className="sm:col-span-2" help={say("Public acknowledgement text printed on wall labels and published via the web API.")}><input {...bind("creditLine")} /></Field>
        <fieldset disabled={Boolean(a)} title={a ? say("Changed by movements, loans, disposal and location counts.") : undefined} className="contents"><Field label={say("Inventory verified")} help={say("Confirm whether staff have physically sighted this object and verified its label against this record.")}><select {...bind("inventoryVerified")}><option value="yes">{say("Verified")}</option><option value="no">{say("Not verified")}</option></select></Field></fieldset>
        <Field label={say("Image URL (or upload on dossier)")} className="sm:col-span-3" help={say("Optional image path. You can also upload and locally process high-res photographs directly on the artwork dossier page.")}><input {...bind("imageUrl")} /></Field>
        <Field label={say("Inscriptions / marks")} className="sm:col-span-3" help={say("Signatures, stamps, foundry marks, or labels physically visible on the front or verso.")}><input {...bind("inscriptionsMarks")} /></Field>
        <Field label={say("Brief description")} className="sm:col-span-3" help={say("Concise visual summary of the work used for identification and public web publishing.")}><textarea {...bind("briefDescription")} /></Field>
        <Field label={say("Provenance")} className="sm:col-span-3" help={say("Chronological ownership history prior to entering the collection, establishing legal title and authenticity.")}><textarea {...bind("provenance")} /></Field>
        <Field label={say("Curatorial notes")} className="sm:col-span-3" help={say("Internal research, exhibition history, or contextual notes for curators (not published by default).")}><textarea {...bind("curatorialNotes")} /></Field>
        {!a && f.legalStatus === "permanent_collection" && (
          <Field
            label={say("Retrospective accessioning reason *")}
            className="sm:col-span-3"
            help={say("Required for direct Super Admin backlog accessioning (for example 'Legacy 2019 inventory migration'). Standard new acquisitions go through Governance & Acquisitions.")}
          >
            <input
              {...bind("retrospectiveReason")}
              required
              aria-required="true"
              minLength={5}
              placeholder={say("e.g. Retrospective backlog cataloguing of existing collection work")}
            />
          </Field>
        )}
      </div>
    </FormDialog>
  );
}
