import { locationName } from "@/lib/location-label";
import { say } from "@/lib/i18n/phrase";
import {ArtworkSelect} from "@/features/paging/artwork-select";
import { PartyField } from "@/features/counterparties/party-field";
import { noParty, partyFields } from "@/features/counterparties/party";
import {ALL_CURRENCIES, unavailableCurrency} from "@/lib/geo-data";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Loader2, FileText, Upload, CheckCircle2, Sparkles } from "lucide-react";
import { useGetArtwork, getGetArtworkQueryKey,
  useCreateMovement, useCreateLocation, useCreateEntryExit,
  useCreateConditionReport, useCreateLoan, useCreateValuation, useListLocations,
  useGetNextEntryExitReference, useUploadDocumentAsset,
  type EntryExitInputRecordType, type LoanInputLoanType,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Field, Options } from "@/components/kit";
import { SearchableSelect } from "@/components/searchable-select";
import { FormDialog, LocationSelect, useDone, useFS, type DP, type S } from "@/components/record-forms/shared";
import { useAppRuntime } from "@/lib/settings-context";
import { safeHref } from "@/lib/safe-url";
import {
  n, num, today, errMsg, ARTWORK_STATUSES, GRADES, LEGAL, LOCATION_TYPES, SECURITY,
  LOAN_STATUSES, TREATMENT, PRIORITIES, VAL_TYPES, ENTRY_REASONS, EXIT_REASONS, VAT,
} from "@/lib/format";

export { ArtworkForm } from "@/components/record-forms/artwork-form";
export { FormDialog };

function PdfUploadField({
  documentType, linkedId,
  url,
  filename,
  onUploaded,
  id,
  "aria-describedby": ariaDescribedBy,
}: {
  documentType:"condition"|"valuation"; linkedId:string;
  url: string;
  filename: string;
  onUploaded: (docUrl: string, docName: string) => void;
  id?: string;
  "aria-describedby"?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadDoc = useUploadDocumentAsset();
  const { toast } = useToast();

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      toast({ title: say("PDF required"), description: say("Please choose a valid .pdf document."), variant: "destructive" });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast({ title: say("File too large"), description: say("Maximum PDF size is 10 MB."), variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = await uploadDoc.mutateAsync({ data: { documentType, artworkId:Number(linkedId), filename: file.name, dataBase64: String(reader.result || "") } });
        onUploaded(result.documentUrl, result.filename);
        toast({ title: say("PDF archived locally"), description: say("{filename} ({value} KB) • SHA256 {value2}", { filename: result.filename, value: Math.round(result.byteSize / 1024), value2: result.checksumSha256.slice(0, 10) }) });
      } catch (e) {
        toast({ title: say("PDF upload failed"), description: errMsg(e), variant: "destructive" });
      } finally {
        if (fileRef.current) fileRef.current.value = "";
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => void handleFile(e.target.files?.[0])} />
      <Button id={id} aria-describedby={ariaDescribedBy} type="button" variant="outline" size="sm" disabled={uploadDoc.isPending} onClick={() => fileRef.current?.click()} data-testid="button-upload-pdf">
        {uploadDoc.isPending ? <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" /> : <Upload className="me-1.5 h-3.5 w-3.5" />}
        {url ? say("Replace PDF") : say("Attach PDF report")}
      </Button>
      {safeHref(url) && (
        <a href={safeHref(url)!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded border border-border bg-muted/50 px-2.5 py-1 text-xs text-foreground hover:border-accent">
          <CheckCircle2 className="h-3.5 w-3.5 text-[hsl(168_40%_34%)]" />
          <FileText className="h-3.5 w-3.5 text-accent" />
          <span className="max-w-[200px] truncate">{filename || say("Attached PDF")}</span>
        </a>
      )}
    </div>
  );
}

export function MovementForm({ open, onOpenChange, artworkId }: DP & { artworkId?: number }) {
  const { f, setF, bind } = useFS({ artworkId: artworkId?.toString() ?? "", toLocationId: "", movedAt: today(), reason: "", authorizedBy: "", handlerName: "", plannedReturnDate: "", notes: "" });
  const m = useCreateMovement();
  const { t } = useAppRuntime();
  const moving = useGetArtwork(Number(f.artworkId), { query: { enabled: !!f.artworkId, queryKey: getGetArtworkQueryKey(Number(f.artworkId)) } });
  const done = useDone(onOpenChange, say("Movement logged"));
  const { toast } = useToast();
  return (
    <FormDialog open={open} onOpenChange={onOpenChange} eyebrow={say("Registrar : Location and movement control")} title={say("Log an object movement")} pending={m.isPending} error={m.error} submitLabel={say("Record movement")}
      onSubmit={() => {
        if (!f.artworkId || !f.toLocationId) {
          toast({ title: say("Select object and destination"), variant: "destructive" });
          return;
        }
        m.mutate({ data: { artworkId: Number(f.artworkId), toLocationId: Number(f.toLocationId), movedAt: n(f.movedAt), reason: f.reason.trim(), authorizedBy: f.authorizedBy.trim(), handlerName: n(f.handlerName), plannedReturnDate: n(f.plannedReturnDate), notes: n(f.notes) } }, done);
      }}>
      <div className="grid gap-4 sm:grid-cols-2">
        {!artworkId && <Field label={say("Object")} className="sm:col-span-2" help={say("Search and select the accessioned object being physically moved.")}><ArtworkSelect value={f.artworkId} onChange={(v) => setF((p) => ({ ...p, artworkId: v }))} /></Field>}
        {f.artworkId && moving.data && <p className="sm:col-span-2 text-sm" data-testid="text-move-from"><span className="text-muted-foreground">{t("moveFrom")}: </span>{moving.data.currentLocationName ? locationName(moving.data.currentLocationName) : t("catUnlocated")}</p>}
        <Field label={say("Destination")} className="sm:col-span-2" help={say("The new vault, gallery, or studio where the object is being placed. Updates its Current Location automatically.")}><LocationSelect blank={say("Search destination location...")} value={f.toLocationId} onChange={(v) => setF((p) => ({ ...p, toLocationId: v }))} internalOnly /></Field>
        <Field label={say("Moved on")} help={say("Date the physical transfer took place.")}><input type="date" {...bind("movedAt")} /></Field>
        <Field label={say("Planned return")} help={say("Expected date the object should return to its Normal Location (leave blank for permanent relocation).")}><input type="date" {...bind("plannedReturnDate")} /></Field>
        <Field label={say("Reason")} className="sm:col-span-2" help={say("Operational reason for moving the work (exhibition hang, conservation check, photography, vault reorganization).")}><input required minLength={2} placeholder={say("Rotation into Gallery 3 hang")} {...bind("reason")} /></Field>
        <Field label={say("Authorised by")} help={say("Registrar or curator who approved the move.")}><input required minLength={2} {...bind("authorizedBy")} /></Field>
        <Field label={say("Handler")} help={say("Art handler or technician who physically carried out the move.")}><input {...bind("handlerName")} /></Field>
        <Field label={say("Notes")} className="sm:col-span-2" help={say("Handling instructions, crate details, or observations during transit.")}><textarea {...bind("notes")} /></Field>
      </div>
    </FormDialog>
  );
}

export function LocationForm({ open, onOpenChange }: DP) {
  const { f, bind } = useFS({ code: "", name: "", locationType: "vault", building: "", floor: "", room: "", storageUnit: "", temperatureTargetC: "21", humidityTargetPct: "50", securityTier: "tier_1", notes: "" });
  const m = useCreateLocation();
  const done = useDone(onOpenChange, say("Location registered"));
  return (
    <FormDialog open={open} onOpenChange={onOpenChange} eyebrow={say("Registrar : Location control")} title={say("Register a location")} pending={m.isPending} error={m.error} submitLabel={say("Add location")}
      onSubmit={() => m.mutate({ data: { code: f.code.trim(), name: f.name.trim(), locationType: f.locationType, building: f.building.trim(), floor: n(f.floor), room: n(f.room), storageUnit: n(f.storageUnit), temperatureTargetC: num(f.temperatureTargetC), humidityTargetPct: num(f.humidityTargetPct), securityTier: f.securityTier, notes: n(f.notes) } }, done)}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={say("Code")} help={say("Short unique code printed on room or rack labels (for example VLT-B2 or GAL-A1).")}><input required minLength={2} placeholder="VLT-B2" {...bind("code")} /></Field>
        <Field label={say("Name")} className="sm:col-span-2" help={say("Human-readable name of the vault, gallery, or conservation lab.")}><input required minLength={2} {...bind("name")} /></Field>
        <Field label={say("Type")} help={say("Functional category: Climate Vault, Gallery, Conservation Lab, Receiving Bay, or External.")}><select {...bind("locationType")}><Options list={LOCATION_TYPES} /></select></Field>
        <Field label={say("Building")} className="sm:col-span-2" help={say("Building or facility name where this space is located.")}><input required placeholder={say("North Annex")} {...bind("building")} /></Field>
        <Field label={say("Floor")} help={say("Floor or basement level (for example B1, Ground, 2).")}><input {...bind("floor")} /></Field>
        <Field label={say("Room")} help={say("Room number or wing identifier.")}><input {...bind("room")} /></Field>
        <Field label={say("Storage unit")} help={say("Specific rack, cabinet, shelf, or bay within the room.")}><input {...bind("storageUnit")} /></Field>
        <Field label={say("Temp target (C)")} help={say("Target ambient temperature in Celsius (typically 20 to 21 C for fine art).")}><input type="number" step="0.1" {...bind("temperatureTargetC")} /></Field>
        <Field label={say("RH target (%)")} help={say("Target relative humidity percentage (typically 45% to 55%).")}><input type="number" step="0.1" {...bind("humidityTargetPct")} /></Field>
        <Field label={say("Security tier")} help={say("Access control level for this space (Tier 1 Vault, Restricted, Standard).")}><select {...bind("securityTier")}><Options list={SECURITY} /></select></Field>
        <Field label={say("Notes")} className="sm:col-span-3" help={say("Environmental monitoring notes, fire suppression, or access restrictions.")}><textarea {...bind("notes")} /></Field>
      </div>
    </FormDialog>
  );
}

export function EntryExitForm({ open, onOpenChange, artworkId, defaultType = "entry", onCreated }: DP & { artworkId?: number; defaultType?: EntryExitInputRecordType; onCreated?: (artworkId: number) => void }) {
  const { f, setF, bind } = useFS({
    recordType: defaultType,
    referenceNumber: "",
    artworkId: artworkId?.toString() ?? "",
    objectSummary: "",
    counterpartyName: "",
    counterpartyContact: "",
    ownerName: "",
    depositorName: "",
    reason: defaultType === "entry" ? "deposit" : "dispatch",
    recordedDate: today(),
    returnDate: "",
    authorizedBy: "",

    termsAccepted: "no",
    liabilityTerms: "",
    riskNotes: "",
    signedByCounterparty: "",
    signedByStaff: "",
    signedAt: "",
    itemCount: "1",
    notes: "",
  });
  const [additional, setAdditional] = useState<string[]>([]);
  const isEntry = f.recordType === "entry";
  // An arrival on loan names its lender as a record, not only as text.
  const onLoan = isEntry && f.reason === "loan_in";
  const [lender, setLender] = useState(noParty());
  const nextRef = useGetNextEntryExitReference(
    { recordType: isEntry ? "entry" : "exit" },
    { query: { enabled: open, staleTime: 0, gcTime: 0, refetchOnMount: "always" } },
  );
  const lastAutoRef = useRef<string>("");

  useEffect(() => {
    const suggested = nextRef.data?.referenceNumber;
    if (!suggested) return;
    setF((p) => {
      if (!p.referenceNumber || p.referenceNumber === lastAutoRef.current) {
        lastAutoRef.current = suggested;
        return { ...p, referenceNumber: suggested };
      }
      return p;
    });
  }, [nextRef.data?.referenceNumber, setF]);

  const m = useCreateEntryExit();
  const done = useDone(onOpenChange, isEntry ? say("Entry receipt issued") : say("Exit receipt issued"));
  return (
    <FormDialog open={open} onOpenChange={onOpenChange} eyebrow={say("Registrar : Object {value}", { value: isEntry ? "entry" : "exit" })} title={isEntry ? say("Record an incoming object") : say("Record an outgoing dispatch")}
      desc={say("Record loans from Loans and owner returns from Check custody. For dispatch, record movement to transit first.")} pending={m.isPending} error={m.error} submitLabel={say("Issue receipt")}
      onSubmit={() =>
        m.mutate(
          {
            data: {
              recordType: f.recordType as EntryExitInputRecordType,
              referenceNumber: f.referenceNumber.trim(),
              artworkId: num(f.artworkId),
              artworkIds: f.artworkId?additional.filter(Boolean).map(Number):undefined,
              createObjectRecord: isEntry && !f.artworkId,
              itemCount: Math.max(1, Number(f.itemCount) || 1),
              objectSummary: f.objectSummary.trim(),
              counterpartyName: (onLoan ? lender.name : f.counterpartyName).trim(),
              ...(onLoan ? partyFields(lender) : {}),
              counterpartyContact: n(f.counterpartyContact),
              ownerName: n(f.ownerName),
              depositorName: n(f.depositorName),
              reason: f.reason,
              recordedDate: f.recordedDate,
              returnDate: n(f.returnDate),
              authorizedBy: f.authorizedBy.trim(),

              termsAccepted: f.termsAccepted === "yes",
              liabilityTerms: n(f.liabilityTerms),
              riskNotes: n(f.riskNotes),
              signedByCounterparty: n(f.signedByCounterparty),
              signedByStaff: n(f.signedByStaff),
              signedAt: n(f.signedAt),
              notes: n(f.notes),
            },
          },
          {
            ...done,
            onSuccess: (row) => {
              if (row.artworkId) onCreated?.(row.artworkId);
              done.onSuccess();
            },
          },
        )
      }>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={say("Direction")} help={say("Choose Entry for items arriving into your care, or Exit for items leaving your premises.")}>
          <select {...bind("recordType")} onChange={(e) => setF((p) => ({ ...p, recordType: e.target.value, reason: e.target.value === "entry" ? "deposit" : "dispatch" }))}>
            <option value="entry">{say("Entry (incoming)")}</option>
            <option value="exit">{say("Exit (outgoing)")}</option>
          </select>
        </Field>
        <Field
          label={isEntry ? say("Entry receipt number") : say("Exit receipt number")}
          help={isEntry ? say("Temporary custody receipt ID (E1, E2...) for an arriving item. Separate from the permanent Accession Number, because not every arriving item joins the collection.") : say("Temporary dispatch receipt ID (X1, X2...) documenting legal release when an object leaves the building.")}
          hint={say("Auto-assigned sequential receipt number")}
        >
          <div className="relative">
            <input required minLength={2} dir="ltr" placeholder={nextRef.data?.referenceNumber ?? (isEntry ? "E1" : "X1")} {...bind("referenceNumber")} className="inp font-mono" />
            <Sparkles className="pointer-events-none absolute end-2.5 top-2.5 h-3.5 w-3.5 text-accent" />
          </div>
        </Field>
        {!artworkId && <Field label={say("Catalogued object")} className="sm:col-span-2" help={say("Link to an existing record if already registered. Leave blank for brand-new unaccessioned arrivals.")}><ArtworkSelect allowNone value={f.artworkId} onChange={(v) => setF((p) => ({ ...p, artworkId: v }))} /></Field>}
        {f.artworkId && <div className="sm:col-span-2 space-y-2">{additional.map((v,i)=><Field key={i} label={say("Additional object {value}", { value: i+1 })}><ArtworkSelect allowNone value={v} onChange={value=>setAdditional(a=>a.map((old,j)=>i===j?value:old))}/></Field>)}<Button type="button" variant="outline" disabled={additional.length>=99} onClick={()=>setAdditional(a=>[...a,""])}>{say("Add another object")}</Button></div>}
        {isEntry && !f.artworkId && (
          <>
            <p className="text-sm">{say("A temporary object will be created using the entry reference.")}</p>
            <Field label={say("Item / part count")} help={say("Number of discrete items or parts covered by this arrival.")}>
              <input type="number" min={1} {...bind("itemCount")} />
            </Field>
          </>
        )}
        <Field label={say("Object summary")} className="sm:col-span-2" help={say("Brief physical description of what crossed the door (crate count, frame, medium) for receipt verification.")}><input required minLength={2} placeholder={say("1 crate, oil on linen, framed")} {...bind("objectSummary")} /></Field>
        {onLoan ? <PartyField value={lender} onChange={setLender} label={say("Lender")} /> : <Field label={isEntry ? say("Counterparty / shipper") : say("Recipient")} help={isEntry ? say("Person, gallery, or shipper delivering the object into your custody.") : say("Person, institution, or courier receiving the object from your care.")}><input required minLength={2} {...bind("counterpartyName")} /></Field>}
        <Field label={say("Contact")} help={say("Phone number or email of the depositor or recipient for receipt confirmation.")}><input {...bind("counterpartyContact")} /></Field>
        <Field label={say("Legal owner name")} help={say("Actual legal owner if different from the person physically delivering the object.")}><input placeholder={say("If different from depositor")} {...bind("ownerName")} /></Field>
        <Field label={say("Depositor name")} help={say("Person or agent authorized to deposit or collect the object on the owner's behalf.")}><input {...bind("depositorName")} /></Field>
        <Field label={say("Reason")} help={say("Purpose of the entry or exit (Acquisition consideration, Deposit, Loan in/out, Conservation, Return).")}><select {...bind("reason")}><Options list={(isEntry ? ENTRY_REASONS : EXIT_REASONS).filter(v=>!["loan_out","return_to_owner"].includes(v))} current={f.reason} /></select></Field>
        <Field label={say("Recorded date")} help={say("Actual date the object arrived at or departed from the facility.")}><input type="date" required {...bind("recordedDate")} /></Field>
        <Field label={say("Expected return")} help={say("Target date the item should be returned (for temporary deposits, loans, or external conservation).")}><input type="date" {...bind("returnDate")} /></Field>
        <Field label={say("Terms accepted")} help={say("Confirm the depositor/recipient accepted standard custody and liability terms.")}>
          <select {...bind("termsAccepted")}><option value="no">{say("Not yet signed")}</option><option value="yes">{say("Terms accepted")}</option></select>
        </Field>
        <Field label={say("Signed date")} help={say("Date the physical or digital custody receipt was signed.")}><input type="date" {...bind("signedAt")} /></Field>
        <Field label={say("Signed by counterparty")} help={say("Name of counterparty signatory on the receipt.")}><input {...bind("signedByCounterparty")} /></Field>
        <Field label={say("Signed by staff")} help={say("Name of institution staff signatory on the receipt.")}><input {...bind("signedByStaff")} /></Field>
        <Field label={say("Liability & custody terms")} className="sm:col-span-2" help={say("Summary of insurance responsibility, time limits, and unclaimed-deposit terms.")}><input placeholder={say("Standard institutional custody terms apply; insured under nail-to-nail policy.")} {...bind("liabilityTerms")} /></Field>
        <Field label={say("Risk / handling notes")} className="sm:col-span-2" help={say("Known pests, hazards, fragile gilding, or special climate requirements noticed on arrival.")}><input {...bind("riskNotes")} /></Field>
        <Field label={say("Authorised by")} className="sm:col-span-2" help={say("Staff member who inspected the transfer and authorized the receipt.")}><input required {...bind("authorizedBy")} /></Field>
        <Field label={say("Notes")} className="sm:col-span-2" help={say("Condition on arrival/departure, crate condition, or special custody terms.")}><textarea {...bind("notes")} /></Field>
      </div>
    </FormDialog>
  );
}

export function ConditionForm({ open, onOpenChange, artworkId }: DP & { artworkId?: number }) {
  const { f, setF, bind } = useFS({ artworkId: artworkId?.toString() ?? "", inspectionDate: today(), inspectorName: "", conditionGrade: "good", summary: "", structuralNotes: "", surfaceNotes: "", environmentalNotes: "", treatmentRecommended: "no", treatmentStatus: "none", nextCheckDue: "", priority: "low", documentUrl: "", documentFilename: "" });
  const m = useCreateConditionReport();
  const done = useDone(onOpenChange, say("Condition report filed"));
  const { toast } = useToast();
  return (
    <FormDialog wide open={open} onOpenChange={onOpenChange} eyebrow={say("Registrar : Condition checking")} title={say("File a condition assessment")} pending={m.isPending} error={m.error} submitLabel={say("File report")}
      onSubmit={() => {
        if (!f.artworkId) {
          toast({ title: say("Please select an object"), variant: "destructive" });
          return;
        }
        m.mutate({ data: { artworkId: Number(f.artworkId), inspectionDate: f.inspectionDate, inspectorName: f.inspectorName.trim(), conditionGrade: f.conditionGrade, summary: f.summary.trim(), structuralNotes: n(f.structuralNotes), surfaceNotes: n(f.surfaceNotes), environmentalNotes: n(f.environmentalNotes), treatmentRecommended: f.treatmentRecommended === "yes", treatmentStatus: f.treatmentStatus, nextCheckDue: n(f.nextCheckDue), priority: f.priority, documentUrl: n(f.documentUrl), documentFilename: n(f.documentFilename) } }, done);
      }}>
      <div className="grid gap-4 sm:grid-cols-3">
        {!artworkId && <Field label={say("Object")} className="sm:col-span-3" help={say("Search and select the object being inspected.")}><ArtworkSelect value={f.artworkId} onChange={(v) => setF((p) => ({ ...p, artworkId: v }))} /></Field>}
        <Field label={say("Inspection date")} help={say("Date the physical examination was carried out.")}><input type="date" required {...bind("inspectionDate")} /></Field>
        <Field label={say("Inspector")} help={say("Conservator or registrar who performed the inspection.")}><input required minLength={2} {...bind("inspectorName")} /></Field>
        <Field label={say("Grade")} help={say("Overall condition rating. Saving this report updates the object's current condition grade automatically.")}><select {...bind("conditionGrade")}><Options list={GRADES} /></select></Field>
        <Field label={say("Summary")} className="sm:col-span-3" help={say("Executive summary of physical state, stability, and any new changes since the last check.")}><textarea required minLength={2} {...bind("summary")} /></Field>
        <Field label={say("Structural")} help={say("Support, stretcher, frame, joints, cracks, or warping observations.")}><textarea {...bind("structuralNotes")} /></Field>
        <Field label={say("Surface")} help={say("Paint layer, varnish, patina, flaking, abrasion, or discoloration notes.")}><textarea {...bind("surfaceNotes")} /></Field>
        <Field label={say("Environmental")} help={say("Light sensitivity, RH/temperature risks, or pest/mold observations.")}><textarea {...bind("environmentalNotes")} /></Field>
        <Field label={say("Treatment recommended")} help={say("Flag Yes if active conservation treatment is required.")}><select {...bind("treatmentRecommended")}><option value="no">{say("No")}</option><option value="yes">{say("Yes")}</option></select></Field>
        <Field label={say("Treatment status")} help={say("Current progress of any recommended conservation work.")}><select {...bind("treatmentStatus")}><Options list={TREATMENT} /></select></Field>
        <Field label={say("Priority")} help={say("Urgency for conservation follow-up (Routine, Low, Medium, High, Urgent).")}><select {...bind("priority")}><Options list={PRIORITIES} /></select></Field>
        <Field label={say("Next check due")} help={say("Scheduled date for the next routine condition inspection (surfaces on Dashboard when due within 60 days).")}><input type="date" {...bind("nextCheckDue")} /></Field>
        <Field label={say("Condition report PDF (optional)")} className="sm:col-span-2" help={say("Upload a signed conservator PDF report with annotated diagrams. Stored locally with a SHA-256 archival checksum.")}>
          <PdfUploadField linkedId={f.artworkId} documentType="condition" url={f.documentUrl} filename={f.documentFilename} onUploaded={(docUrl, docName) => setF((p) => ({ ...p, documentUrl: docUrl, documentFilename: docName }))} />
        </Field>
      </div>
    </FormDialog>
  );
}

export function LoanForm({ open, onOpenChange, artworkId }: DP & { artworkId?: number }) {
  const { settings } = useAppRuntime();
  const defaultCurrency = settings?.currencyCode || "";
  const { f, setF, bind } = useFS({ loanNumber: "", loanType: "loan_out", artworkId: artworkId?.toString() ?? "", contactName: "", contactEmail: "", exhibitionTitle: "", startDate: today(), endDate: "", status: "requested", insuranceValueAed: "", currency: defaultCurrency, courierRequired: "yes", specialConditions: "", notes: "" });
  const m = useCreateLoan();
  const [party, setParty] = useState(noParty());
  const [site, setSite] = useState("");
  const done = useDone(onOpenChange, say("Loan agreement registered"));
  const { toast } = useToast();
  return (
    <FormDialog wide open={open} onOpenChange={onOpenChange} eyebrow={say("Registrar : Loans in and loans out")} title={say("Draft a loan agreement")} pending={m.isPending} error={m.error} submitLabel={say("Register loan")}
      onSubmit={() => {
        if (!f.artworkId) {
          toast({ title: say("Please select an object"), variant: "destructive" });
          return;
        }
        m.mutate({ data: { loanNumber: f.loanNumber.trim(), loanType: f.loanType as LoanInputLoanType, artworkId: Number(f.artworkId), institutionName: party.name.trim(), ...partyFields(party), counterpartySite: f.loanType === "loan_out" ? site.trim() || null : null, contactName: n(f.contactName), contactEmail: n(f.contactEmail), exhibitionTitle: n(f.exhibitionTitle), startDate: f.startDate, endDate: f.endDate, status: f.status, insuranceValueAed: n(f.insuranceValueAed), currency: f.currency || defaultCurrency, courierRequired: f.courierRequired === "yes", specialConditions: n(f.specialConditions), notes: n(f.notes) } }, done);
      }}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={say("Loan number")} help={say("Unique agreement reference for this loan (for example LO-2026-007 for outward or LI-2026-003 for inward).")}><input required minLength={2} placeholder={say("LO-2026-007")} {...bind("loanNumber")} /></Field>
        <Field label={say("Direction")} help={say("Loan Out when lending your object to another museum; Loan In when borrowing an external work.")}><select {...bind("loanType")}><option value="loan_out">{say("Loan out")}</option><option value="loan_in">{say("Loan in")}</option></select></Field>
        <Field label={say("Status")} help={say("New loans start in Requested status for two-person approval before activation.")}><select {...bind("status")} disabled><option value="requested">{say("Requested")}</option></select></Field>
        {!artworkId && <Field label={say("Object")} className="sm:col-span-3" help={say("Search and select the object covered by this loan agreement.")}><ArtworkSelect value={f.artworkId} onChange={(v) => setF((p) => ({ ...p, artworkId: v }))} /></Field>}
        <PartyField value={party} onChange={setParty} label={say("Partner institution")} placeholder={say("Example Cultural Museum")} />
        {f.loanType === "loan_out" && <Field label={say("Site or venue")} help={say("Only if this borrower keeps works at more than one place.")}><input className="inp" data-testid="input-party-site" maxLength={200} value={site} onChange={(e) => setSite(e.target.value)} /></Field>}
        <Field label={say("Exhibition")} help={say("Name of the exhibition or research program for which the work is lent.")}><input {...bind("exhibitionTitle")} /></Field>
        <Field label={say("Contact name")} help={say("Partner registrar or curator managing the loan.")}><input {...bind("contactName")} /></Field>
        <Field label={say("Contact email")} help={say("Official email address for loan correspondence and facility reports.")}><input type="email" {...bind("contactEmail")} /></Field>
        <Field label={say("Currency (ISO 4217)")} help={say("Per-loan insurance currency for international borrowing or lending agreements.")}><select {...bind("currency")}>{unavailableCurrency(f.currency) && <option value={f.currency} disabled>{say("{currency} (unavailable)", { currency: f.currency })}</option>}{ALL_CURRENCIES.map(({code:c}) => <option key={c} value={c}>{c}</option>)}</select></Field>
        <Field label={say("Insurance value ({value})", { value: f.currency || defaultCurrency })} help={say("Agreed nail-to-nail insurance valuation for the duration of the loan (exact decimal string).")}><input type="text" inputMode="decimal" placeholder="150000" {...bind("insuranceValueAed")} /></Field>
        <Field label={say("Start date")} help={say("Date the loan period begins and insurance cover takes effect.")}><input type="date" required {...bind("startDate")} /></Field>
        <Field label={say("End date")} help={say("Contractual return date. Active loans past this date are flagged Overdue on the Dashboard.")}><input type="date" required {...bind("endDate")} /></Field>
        <Field label={say("Courier")} help={say("Indicate whether a museum courier must accompany the artwork during transit and installation.")}><select {...bind("courierRequired")}><option value="yes">{say("Required")}</option><option value="no">{say("Not required")}</option></select></Field>
        <Field label={say("Special conditions")} className="sm:col-span-3" help={say("Display lighting limits (lux), climate tolerances, security, or framing requirements.")}><textarea placeholder={say("50 lux max, RH 45 to 55%, no flash")} {...bind("specialConditions")} /></Field>
        <Field label={say("Notes")} className="sm:col-span-3" help={say("Additional shipping, customs, or facility report notes.")}><textarea {...bind("notes")} /></Field>
      </div>
    </FormDialog>
  );
}

export function ValuationForm({ open, onOpenChange, artworkId }: DP & { artworkId?: number }) {
  const { settings } = useAppRuntime();
  const defaultCurrency = settings?.currencyCode || "";
  const { f, setF, bind } = useFS({ artworkId: artworkId?.toString() ?? "", valuationType: "insurance", amountAed: "", currency: defaultCurrency, valuerName: "", valuerOrganization: "", valuationDate: today(), renewalDueDate: "", vatTreatment: VAT[0], notes: "", documentUrl: "", documentFilename: "" });
  const m = useCreateValuation();
  const done = useDone(onOpenChange, say("Valuation recorded"));
  const { toast } = useToast();
  const activeCurrency = f.currency || defaultCurrency;
  return (
    <FormDialog open={open} onOpenChange={onOpenChange} eyebrow={say("Registrar : Valuation")} title={say("Record a {activeCurrency} valuation", { activeCurrency: activeCurrency })} pending={m.isPending} error={m.error} submitLabel={say("Record valuation")}
      onSubmit={() => {
        if (!f.artworkId) {
          toast({ title: say("Please select an object"), variant: "destructive" });
          return;
        }
        m.mutate({ data: { artworkId: Number(f.artworkId), valuationType: f.valuationType, amountAed: f.amountAed.trim(), currency: activeCurrency, valuerName: f.valuerName.trim(), valuerOrganization: n(f.valuerOrganization), valuationDate: f.valuationDate, renewalDueDate: n(f.renewalDueDate), vatTreatment: n(f.vatTreatment), notes: n(f.notes), documentUrl: n(f.documentUrl), documentFilename: n(f.documentFilename) } }, done);
      }}>
      <div className="grid gap-4 sm:grid-cols-2">
        {!artworkId && <Field label={say("Object")} className="sm:col-span-2" help={say("Search and select the object being valued.")}><ArtworkSelect value={f.artworkId} onChange={(v) => setF((p) => ({ ...p, artworkId: v }))} /></Field>}
        <Field label={say("Type")} help={say("Purpose of the valuation: Insurance replacement, Market appraisal, Customs declaration, or Institutional audit.")}><select {...bind("valuationType")}><Options list={VAL_TYPES} /></select></Field>
        <Field label={say("Currency (ISO 4217)")} help={say("Per-valuation currency for international appraisals (defaults to organization currency).")}><select {...bind("currency")}>{unavailableCurrency(f.currency) && <option value={f.currency} disabled>{say("{currency} (unavailable)", { currency: f.currency })}</option>}{ALL_CURRENCIES.map(({code:c}) => <option key={c} value={c}>{c}</option>)}</select></Field>
        <Field label={say("Amount ({activeCurrency})", { activeCurrency: activeCurrency })} className="sm:col-span-2" help={say("Exact decimal valuation figure in the selected currency. Confidential and excluded from public APIs.")}><input type="text" inputMode="decimal" placeholder="250000" required {...bind("amountAed")} /></Field>
        <Field label={say("Valuer")} help={say("Name of the accredited appraiser, specialist, or internal registrar who determined the value.")}><input required minLength={2} {...bind("valuerName")} /></Field>
        <Field label={say("Organisation")} help={say("Appraisal firm, auction house, or insurer issuing the valuation.")}><input {...bind("valuerOrganization")} /></Field>
        <Field label={say("Valuation date")} help={say("Effective date of the valuation certificate (cannot be in the future).")}><input type="date" max={today()} required {...bind("valuationDate")} /></Field>
        <Field label={say("Renewal due")} help={say("Recommended revaluation date (typically every 3 to 5 years for insurance cover).")}><input type="date" {...bind("renewalDueDate")} /></Field>
        <Field label={say("{value} treatment", { value: settings?.taxLabel ?? say("Tax") })} className="sm:col-span-2" help={say("Applicable tax or VAT treatment recorded for institutional accounting and audit compliance.")}><select {...bind("vatTreatment")}><option value="">{say("Not recorded")}</option>{VAT.map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
        <Field label={say("Appraisal / insurance PDF (optional)")} className="sm:col-span-2" help={say("Upload the signed valuation certificate or insurance schedule PDF. Stored locally with a SHA-256 checksum.")}>
          <PdfUploadField linkedId={f.artworkId} documentType="valuation" url={f.documentUrl} filename={f.documentFilename} onUploaded={(docUrl, docName) => setF((p) => ({ ...p, documentUrl: docUrl, documentFilename: docName }))} />
        </Field>
        <Field label={say("Notes")} className="sm:col-span-2" help={say("Comparable auction results, market commentary, or coverage conditions.")}><textarea {...bind("notes")} /></Field>
      </div>
    </FormDialog>
  );
}
