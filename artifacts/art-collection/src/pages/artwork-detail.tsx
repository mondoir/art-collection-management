import { locationName } from "@/lib/location-label";
import { say, serverText } from "@/lib/i18n/phrase";
import { History } from "@/features/records/history";
import {Vault} from "@/features/documents/vault";
import { ArtworkAuthorities } from "@/features/authorities/links";
import { StandardDescription } from "@/features/description/panel";
import { ArtworkExhibitions } from "@/features/exhibitions/history";
import { ArtworkRelations } from "@/features/relations/panel";
import { ArtworkProvenance } from "@/features/provenance/panel";
import {CustodyPanel} from "@/features/disposal/custody-panel";
import { useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useParams } from "wouter";
import { ArrowLeft, Pencil, Archive, Trash2, MoveRight, Stethoscope, Coins, Handshake, ArrowLeftRight, ImageOff, Loader2, Upload, Hash, QrCode } from "lucide-react";
import { useGetArtwork, getGetArtworkQueryKey, useDeleteArtwork, useUploadMediaAsset, useListMediaAssets } from "@workspace/api-client-react";
import { Page, Panel, Pill, ResponsiveTable, SkeletonRows, ErrorState, Th, Td } from "@/components/kit";
import { getCsrfToken } from "@/components/auth-gate";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ArtworkForm, MovementForm, ConditionForm, ValuationForm, LoanForm, EntryExitForm } from "@/components/forms";
import { useToast } from "@/hooks/use-toast";
import { useRefresh } from "@/lib/use-refresh";
import { useAppRuntime } from "@/lib/settings-context";
import { processImageLocally } from "@/lib/image-processor";
import { errMsg, fmtDate, human, today } from "@/lib/format";

type Dlg = null | "edit" | "move" | "cond" | "val" | "loan" | "ee" | "delete" | "archive" | "renumber";

async function postAction(path: string, body: Record<string, unknown>) {
  const base = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
  const res = await fetch(`${base}/api${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": getCsrfToken() },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(serverText(err.error ?? "") || res.statusText);
  }
  return res.json();
}

export default function ArtworkDetailPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const [, nav] = useLocation();
  const [dlg, setDlg] = useState<Dlg>(null);
  const { toast } = useToast();
  const refresh = useRefresh();
  const { formatMoney, settings, operator, t, tEnum } = useAppRuntime();
  const can = operator?.permissions;
  const fileRef = useRef<HTMLInputElement>(null);
  const [processingImg, setProcessingImg] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);

  // Formal Deaccession (F4) form state
  const [deaccReason, setDeaccReason] = useState("");
  const [deaccApprovedBy, setDeaccApprovedBy] = useState("Collections Committee");
  const [deaccDate, setDeaccDate] = useState(() => today());
  const [deaccRef, setDeaccRef] = useState("");
  const [deaccMethod, setDeaccMethod] = useState("transfer");
  const [deaccRecipient, setDeaccRecipient] = useState("");

  // Super Admin Renumber (F3) form state
  const [newNumber, setNewNumber] = useState("");
  const [renumberReason, setRenumberReason] = useState("");

  const { data: a, isLoading, isError, error, refetch } = useGetArtwork(id, { query: { enabled: !!id, queryKey: getGetArtworkQueryKey(id) } });
  const { data: mediaList, refetch: refetchMedia } = useListMediaAssets({ artworkId: id });
  const uploadMedia = useUploadMediaAsset();
  const del = useDeleteArtwork();
  const close = (o: boolean) => !o && setDlg(null);

  const handleImageSelect = async (file: File | undefined) => {
    if (!file) return;
    // A new photograph withdraws a published object until it is reviewed again.
    if (a?.isPublished && !window.confirm(t("pubWithdrawConfirm"))) {
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setProcessingImg(true);
    try {
      const processed = await processImageLocally(file);
      const saved = await uploadMedia.mutateAsync({
        data: {
          artworkId: id,
          filename: processed.filename,
          mimeType: processed.mimeType,
          width: processed.width,
          height: processed.height,
          originalBytes: processed.originalBytes,
          displayDataBase64: processed.displayDataBase64,
          thumbDataBase64: processed.thumbDataBase64,
        },
      });
      await Promise.all([refetch(), refetchMedia()]);
      refresh();
      const savedPct = Math.max(0, Math.round((1 - saved.displayBytes / saved.originalBytes) * 100));
      toast({
        title: say("Local image processed and archived"),
        description: say("{width}x{height} ({savedPct}% smaller) : SHA256 {value}", { width: saved.width, height: saved.height, savedPct: savedPct, value: saved.checksumSha256.slice(0, 12) }),
      });
    } catch (e) {
      toast({ title: say("Image processing failed"), description: errMsg(e), variant: "destructive" });
    } finally {
      setProcessingImg(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  if (isLoading) return <Page><SkeletonRows rows={10} /></Page>;
  if (!Number.isInteger(id) || id <= 0) return <Page><ErrorState onRetry={() => nav("/catalogue")} error={{ status: 404, message: t("artNotFound") }} /></Page>;
  if (isError || !a) return <Page><h1 className="sr-only">{t("artNotFound")}</h1><ErrorState onRetry={() => refetch()} error={error} message={say("This object record could not be loaded. It may have been removed.")} /></Page>;

  const meta: [string, ReactNode][] = [
    [a.accessionNumber ? say("Accession number") : say("Temporary number"), <span className="font-mono">{a.accessionNumber ?? a.objectNumber}</span>], [say("Artist / maker"), a.artistMaker], [say("Date"), a.creationDate], [say("Period / culture"), a.periodCulture],
    [say("Classification"), human(a.classification)], [say("Medium / materials"), a.mediumMaterials], [say("Dimensions"), a.dimensions], [say("Weight"), a.weightKg != null ? `${a.weightKg} kg` : null],
    [say("Inscriptions / marks"), a.inscriptionsMarks], [say("Legal status"), human(a.legalStatus)], [say("Acquisition"), [a.acquisitionMethod && tEnum(a.acquisitionMethod), a.acquisitionSource].filter(Boolean).join(", ") || null],
    [say("Acquired"), a.acquisitionDate ? fmtDate(a.acquisitionDate) : null], [say("Credit line"), a.creditLine], [say("Normal location"), a.normalLocationName && locationName(a.normalLocationName)], [say("Current location"), a.currentLocationName && locationName(a.currentLocationName)],
    [say("Insurance policy"), a.insurancePolicyRef], [say("Last inventory"), a.lastInventoryDate ? fmtDate(a.lastInventoryDate) : null], [say("Inventory"), a.inventoryVerified ? say("Verified") : say("Unverified")],
  ];

  return (
    <Page>
      <Link href="/catalogue" className="eyebrow mb-5 inline-flex items-center gap-1.5 hover:!text-foreground" data-testid="link-back"><ArrowLeft className="h-3 w-3" />{" "}{say("Accession register")}</Link>
      <div className="grid gap-8 xl:grid-cols-[360px_1fr]">
        <div>
          <div className="aspect-[4/5] overflow-hidden rounded-md border border-card-border bg-[hsl(224_30%_18%)] shadow-[0_30px_60px_-30px_hsl(224_48%_15%/.6)]">
            {a.imageUrl ? <img src={a.imageUrl} alt={a.title} className="h-full w-full object-contain" data-testid="img-artwork" /> : (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-sidebar-foreground/70"><ImageOff className="h-8 w-8" /><span className="eyebrow !text-sidebar-foreground/70">{say("No photograph on file")}</span></div>
            )}
          </div>
          <div className="mt-3">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => void handleImageSelect(e.target.files?.[0])}
            />
            {can?.canMutateCatalogue && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              disabled={processingImg || uploadMedia.isPending}
              onClick={() => fileRef.current?.click()}
              data-testid="button-upload-media"
            >
              {processingImg || uploadMedia.isPending ? (
                <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="me-1.5 h-3.5 w-3.5" />
              )}
              {processingImg || uploadMedia.isPending ? t("processingImage") : t("uploadImage")}
            </Button>
            )}
            {mediaList && mediaList.length > 0 && (
              <>
                <ul className="mt-2 flex flex-wrap gap-2" aria-label={t("artPhotographs")}>
                  {mediaList.map((m, index) => (
                    <li key={m.id}>
                      <a href={m.displayUrl} target="_blank" rel="noreferrer" className="block h-16 w-16 overflow-hidden rounded border border-border hover:border-accent">
                        <img src={m.thumbUrl} alt={t("artPhotograph", { title: a.title, number: index + 1 })} loading="lazy" className="h-full w-full object-cover" />
                      </a>
                    </li>
                  ))}
                </ul>
                <details className="mt-2 rounded border border-border bg-card px-3 py-2 font-mono text-[10.5px] text-muted-foreground">
                  <summary className="cursor-pointer">{t("artFileDetails")}</summary>
                  {mediaList.map((m) => (
                    <div key={m.id} className="mt-2 break-all">
                      {m.width}x{m.height} : {m.mimeType.replace("image/", "").toUpperCase()} ({Math.round(m.displayBytes / 1024)}{" "}{say("KB)")}<br />{say("SHA256: {checksumSha256}", { checksumSha256: m.checksumSha256 })}
                    </div>
                  ))}
                </details>
              </>
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <QA icon={QrCode} label={say("Print label")} onClick={() => nav(`/labels?objects=${id}`)} id="label" />
            {can?.canMutateCatalogue && <QA icon={MoveRight} label={t("artLogMovement")} onClick={() => setDlg("move")} id="move" />}
            {can?.canLogCondition && <QA icon={Stethoscope} label={t("artConditionReport")} onClick={() => setDlg("cond")} id="condition" />}
            {can?.canViewValuations && <QA icon={Coins} label={t("artValuation")} onClick={() => setDlg("val")} id="valuation" />}
            {can?.canManageLoans && <QA icon={Handshake} label={t("artLoanAgreement")} onClick={() => setDlg("loan")} id="loan" />}
            {can?.canManageLoans && <QA icon={ArrowLeftRight} label={t("artEntryExitReceipt")} onClick={() => setDlg("ee")} id="entry-exit" />}
            {can?.canMutateCatalogue && <QA icon={Pencil} label={t("artEditRecord")} onClick={() => setDlg("edit")} id="edit" />}
          </div>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><Pill value={a.status} /><Pill value={a.conditionGrade} />{(a.historyTotals?.conditionReports ?? a.conditionReports.length) === 0 && <span className="text-xs text-muted-foreground">{t("condNoneOnFile")}</span>}<span className="eyebrow" dir="ltr">{a.accessionNumber ?? a.objectNumber}</span></div>
          <h1 className="mt-3 font-display text-4xl font-light leading-tight md:text-5xl" data-testid="text-title">{a.title}</h1>
          <p className="mt-2 text-lg text-muted-foreground">{a.artistMaker}{a.creationDate && `, ${a.creationDate}`}</p>
          {a.status==="deaccessioned"&&<CustodyPanel key={id} id={id} location={a.currentLocationName && locationName(a.currentLocationName)} canVerify={operator?.user.role==="registrar"||operator?.user.role==="super_admin"} onChange={async()=>{await refetch();refresh()}}/>}
          <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-y border-border py-4">
            <div><div className="eyebrow">{t("artRecordedValuation")}</div><div className="break-words font-display text-3xl" dir="ltr" data-testid="text-valuation">{can?.canViewValuations ? formatMoney(a.valuationAed, a.valuationCurrency) : t("inRestricted")}</div></div>
            <div className="flex flex-wrap gap-2">
              {operator?.user.role === "super_admin" && (
                <Button variant="outline" size="sm" onClick={() => { setNewNumber(a.accessionNumber ?? a.objectNumber ?? ""); setRenumberReason(""); setDlg("renumber"); }} data-testid="button-renumber">
                  <Hash className="me-1.5 h-3.5 w-3.5" />{" "}{say("Renumber")}</Button>
              )}
              {(operator?.user.role === "super_admin" || operator?.user.role === "registrar") && (
                <Button variant="outline" size="sm" onClick={() => setDlg("archive")} disabled={a.status === "deaccessioned"} data-testid="button-archive">
                  <Archive className="me-1.5 h-3.5 w-3.5" /> {t("artDeaccession")}
                </Button>
              )}
              {can?.canMutateCatalogue && a.legalStatus !== "permanent_collection" && a.status!=="deaccessioned" && (
                <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => setDlg("delete")} data-testid="button-delete">
                  <Trash2 className="me-1.5 h-3.5 w-3.5" /> {t("artDelete")}
                </Button>
              )}
            </div>
          </div>
          {a.briefDescription && <p className="mt-5 max-w-3xl font-display text-lg font-light leading-relaxed">{a.briefDescription}</p>}

          <Tabs defaultValue="record" className="mt-6">
            <TabsList className="h-auto flex-wrap justify-start gap-1 bg-transparent p-0">
              {[["record", t("artTabRecord")],["documents", t("artTabDocuments")], ["movements", `${t("artTabMovements")} ${a.historyTotals?.movements ?? a.movements.length}`], ["condition", `${t("artTabCondition")} ${a.historyTotals?.conditionReports ?? a.conditionReports.length}`], ["loans", `${t("artTabLoans")} ${a.historyTotals?.loans ?? a.loans.length}`], ["valuations", `${t("artTabValuations")} ${a.historyTotals?.valuations ?? a.valuations.length}`], ["ee", `${t("artTabEntryExit")} ${a.historyTotals?.entryExits ?? a.entryExits.length}`]].map(([v, l]) => (
                <TabsTrigger key={v} value={v} data-testid={`tab-${v}`} className="rounded-sm border border-transparent px-3 py-1.5 text-xs data-[state=active]:border-border data-[state=active]:bg-card data-[state=active]:shadow-none">{l}</TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="record">
              <Panel>
                <dl className="grid sm:grid-cols-2">
                  {meta.map(([k, v]) => <div key={k} className="border-b border-border px-5 py-3 sm:odd:border-r"><dt className="eyebrow">{k}</dt><dd className="mt-0.5 text-sm">{v || <span className="text-muted-foreground">{say("Not recorded")}</span>}</dd></div>)}
                </dl>
                {[[say("Provenance"), a.provenance], [say("Curatorial notes"), a.curatorialNotes]].map(([k, v]) => v && <div key={k} className="border-b border-border px-5 py-4 last:border-0"><div className="eyebrow">{k}</div><p className="mt-1 whitespace-pre-line text-sm">{v}</p></div>)}
              </Panel>
              <div className="mt-4"><ArtworkProvenance key={id} artworkId={id} /></div>
              <div className="mt-4"><StandardDescription key={id} artworkId={id} /></div>
              <div className="mt-4"><ArtworkAuthorities key={id} artworkId={id} /></div>
              <div className="mt-4"><ArtworkRelations key={id} artworkId={id} /></div>
              <div className="mt-4"><ArtworkExhibitions key={id} artworkId={id} /></div>
            </TabsContent>
            <TabsContent value="documents"><Vault key={id} id={id} title={a.title}/></TabsContent>
            <TabsContent value="movements"><History artworkId={a.id} kind="movements" first={a.movements} total={a.historyTotals?.movements}>{(rows) => <Table empty={say("No movements logged")} head={[say("Date"), say("From"), say("To"), say("Reason"), say("Authorised")]} rows={rows.map((m) => [fmtDate(m.movedAt), m.fromLocationName ? locationName(m.fromLocationName) : say("Origin"), <b className="font-medium">{locationName(m.toLocationName ?? "")}</b>, m.reason, m.authorizedBy])} />}</History></TabsContent>
            <TabsContent value="condition"><History artworkId={a.id} kind="conditionReports" first={a.conditionReports} total={a.historyTotals?.conditionReports}>{(rows) => <Table empty={say("No condition reports")} head={[say("Inspected"), say("Grade"), say("Summary"), say("Treatment"), say("Next due")]} rows={rows.map((c) => [fmtDate(c.inspectionDate), <Pill value={c.conditionGrade} />, c.summary, <Pill value={c.treatmentStatus} />, fmtDate(c.nextCheckDue)])} />}</History></TabsContent>
            <TabsContent value="loans"><History artworkId={a.id} kind="loans" first={a.loans} total={a.historyTotals?.loans}>{(rows) => <Table empty={say("No loans")} head={[say("Loan"), say("Type"), say("Institution"), say("Period"), say("Status")]} rows={rows.map((l) => [<span className="font-mono text-xs">{l.loanNumber}</span>, human(l.loanType), l.institutionName, `${fmtDate(l.startDate)} to ${fmtDate(l.endDate)}`, <Pill value={l.status} />])} />}</History></TabsContent>
            <TabsContent value="valuations"><History artworkId={a.id} kind="valuations" first={a.valuations} total={a.historyTotals?.valuations}>{(rows) => <Table empty={say("No valuations")} head={[say("Date"), say("Type"), say("Amount"), say("Valuer"), say("Renewal")]} rows={rows.map((v) => [fmtDate(v.valuationDate), human(v.valuationType), v.valuationType === "valuation_withdrawn" ? <span className="text-xs italic text-muted-foreground">{say("Withdrawn")}</span> : <span className="font-mono">{formatMoney(v.amountAed, v.currency)}</span>, v.valuerName, fmtDate(v.renewalDueDate)])} />}</History></TabsContent>
            <TabsContent value="ee"><History artworkId={a.id} kind="entryExits" first={a.entryExits} total={a.historyTotals?.entryExits}>{(rows) => <Table empty={say("No entry or exit receipts")} head={[say("Date"), say("Direction"), say("Reference"), say("Counterparty"), say("Status")]} rows={rows.map((e) => [fmtDate(e.recordedDate), <Pill value={e.recordType} />, <span className="font-mono text-xs">{e.referenceNumber}</span>, e.counterpartyName, <Pill value={e.status} />])} />}</History></TabsContent>
          </Tabs>
        </div>
      </div>

      {dlg === "edit" && <ArtworkForm open onOpenChange={close} artwork={a} />}
      {dlg === "move" && <MovementForm open onOpenChange={close} artworkId={a.id} />}
      {dlg === "cond" && <ConditionForm open onOpenChange={close} artworkId={a.id} />}
      {dlg === "val" && <ValuationForm open onOpenChange={close} artworkId={a.id} />}
      {dlg === "loan" && <LoanForm open onOpenChange={close} artworkId={a.id} />}
      {dlg === "ee" && <EntryExitForm open onOpenChange={close} artworkId={a.id} />}
      <AlertDialog open={dlg === "delete"} onOpenChange={close}>
        <AlertDialogContent className="bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl font-light">{say("Delete this non-accessioned record?")}</AlertDialogTitle>
            <AlertDialogDescription>{say("{accessionNumber} will be removed from active listings. The audit trail keeps a permanent record of the action.", { accessionNumber: a.accessionNumber ?? a.objectNumber })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-confirm">{say("Keep record")}</AlertDialogCancel>
            <AlertDialogAction data-testid="button-confirm" className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                del.mutate({ id: a.id }, { onSuccess: () => { refresh(); toast({ title: say("Record deleted"), description: a.accessionNumber ?? a.objectNumber }); nav("/catalogue"); }, onError: (er) => toast({ title: say("Delete failed"), description: errMsg(er), variant: "destructive" }) });
              }}>
              {del.isPending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}{say("Delete record")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={dlg === "archive"} onOpenChange={close}>
        <DialogContent className="max-w-lg bg-card">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-light">{say("Record deaccession approval")}</DialogTitle>
            <DialogDescription>{say("Approval removes {accessionNumber} from the public catalogue. Its location stays on record until physical handover or destruction is verified.", { accessionNumber: a.accessionNumber ?? a.objectNumber })}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2 text-sm">
            <div>
              <label className="eyebrow mb-1 block">{say("Governing approval body")}</label>
              <input className="inp w-full" value={deaccApprovedBy} onChange={(e) => setDeaccApprovedBy(e.target.value)} placeholder={say("Board of Trustees / Collections Committee")} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="eyebrow mb-1 block">{say("Approval date")}</label>
                <input type="date" className="inp w-full" value={deaccDate} onChange={(e) => setDeaccDate(e.target.value)} />
              </div>
              <div>
                <label className="eyebrow mb-1 block">{say("Minute / resolution reference")}</label>
                <input className="inp w-full" value={deaccRef} onChange={(e) => setDeaccRef(e.target.value)} placeholder={say("MIN-2026-04")} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="eyebrow mb-1 block">{say("Disposal method")}</label>
                <select className="inp w-full" value={deaccMethod} onChange={(e) => setDeaccMethod(e.target.value)}>
                  <option value="transfer">{say("Transfer to another institution")}</option>
                  <option value="sale">{say("Sale")}</option>
                  <option value="return">{say("Return to donor / owner")}</option>
                  <option value="destruction">{say("Destruction (irreparable)")}</option>
                </select>
              </div>
              <div>
                <label className="eyebrow mb-1 block">{say("Recipient (if applicable)")}</label>
                <input className="inp w-full" value={deaccRecipient} onChange={(e) => setDeaccRecipient(e.target.value)} placeholder={say("Receiving museum or buyer")} />
              </div>
            </div>
            <div>
              <label className="eyebrow mb-1 block">{say("Reason for deaccession")}</label>
              <textarea className="inp w-full min-h-[72px]" value={deaccReason} onChange={(e) => setDeaccReason(e.target.value)} placeholder={say("Outside collecting policy, duplicate, irreparable condition...")} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDlg(null)}>{say("Cancel")}</Button>
            <Button
              disabled={submittingAction || !deaccReason.trim() || !deaccRef.trim() || !deaccApprovedBy.trim()}
              onClick={async () => {
                setSubmittingAction(true);
                try {
                  await postAction(`/artworks/${a.id}/deaccession`, {
                    reason: deaccReason.trim(),
                    approvedBy: deaccApprovedBy.trim(),
                    approvalDate: deaccDate,
                    minuteReference: deaccRef.trim(),
                    disposalMethod: deaccMethod,
                    recipient: deaccRecipient.trim() || undefined,
                  });
                  await refetch();
                  refresh();
                  setDlg(null);
                  toast({ title: say("Object formally deaccessioned"), description: say("{accessionNumber} remains in physical custody until handover or destruction is verified.", { accessionNumber: a.accessionNumber ?? a.objectNumber }) });
                } catch (er) {
                  toast({ title: say("Deaccession failed"), description: errMsg(er), variant: "destructive" });
                } finally {
                  setSubmittingAction(false);
                }
              }}
            >
              {submittingAction && <Loader2 className="me-2 h-4 w-4 animate-spin" />}{say("Record approval")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dlg === "renumber"} onOpenChange={close}>
        <DialogContent className="max-w-md bg-card">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-light">{say("Renumber Object (Super Admin)")}</DialogTitle>
            <DialogDescription>{say("Previous number {accessionNumber} will be preserved automatically in Other Numbers and the audit trail.", { accessionNumber: a.accessionNumber ?? a.objectNumber })}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2 text-sm">
            <div>
              <label className="eyebrow mb-1 block">{say("New object / accession number")}</label>
              <input className="inp w-full font-mono" value={newNumber} onChange={(e) => setNewNumber(e.target.value)} />
            </div>
            <div>
              <label className="eyebrow mb-1 block">{say("Reason for renumbering")}</label>
              <textarea className="inp w-full min-h-[72px]" value={renumberReason} onChange={(e) => setRenumberReason(e.target.value)} placeholder={say("Correcting transcription error from legacy paper register...")} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDlg(null)}>{say("Cancel")}</Button>
            <Button
              disabled={submittingAction || !newNumber.trim() || !renumberReason.trim()}
              onClick={async () => {
                setSubmittingAction(true);
                try {
                  await postAction(`/artworks/${a.id}/renumber`, {
                    newNumber: newNumber.trim(),
                    reason: renumberReason.trim(),
                  });
                  await refetch();
                  refresh();
                  setDlg(null);
                  toast({ title: say("Object renumbered"), description: `${a.accessionNumber ?? a.objectNumber} -> ${newNumber.trim()}` });
                } catch (er) {
                  toast({ title: say("Renumber failed"), description: errMsg(er), variant: "destructive" });
                } finally {
                  setSubmittingAction(false);
                }
              }}
            >
              {submittingAction && <Loader2 className="me-2 h-4 w-4 animate-spin" />}{say("Save New Number")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function QA({ icon: Icon, label, onClick, id }: { icon: typeof Pencil; label: string; onClick: () => void; id: string }) {
  return (
    <button onClick={onClick} data-testid={`button-quick-${id}`} className="group flex items-center gap-2 rounded border border-border bg-card px-3 py-2.5 text-start text-[13px] transition-all hover:-translate-y-px hover:border-accent/50 hover:shadow-sm">
      <Icon className="h-4 w-4 text-accent transition-transform group-hover:scale-110" />{label}
    </button>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  return (
    <Panel>
      {rows.length === 0 ? <p className="px-5 py-10 text-center font-display text-lg text-muted-foreground">{empty}</p> : (
        <ResponsiveTable><table className="w-full"><thead className="border-b border-border bg-muted/40"><tr>{head.map((h) => <Th key={h}>{h}</Th>)}</tr></thead>
          <tbody className="divide-y divide-border">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <Td key={j}>{c}</Td>)}</tr>)}</tbody></table></ResponsiveTable>
      )}
    </Panel>
  );
}
