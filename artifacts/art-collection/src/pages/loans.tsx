import { locationLabel } from "@/lib/location-label";
import { say } from "@/lib/i18n/phrase";
import {usePages} from "@/features/paging/use-pages";
import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Plus, Handshake, ChevronRight, Truck, Loader2, ExternalLink, Pencil } from "lucide-react";
import {  useListLocations, useUpdateLoan, type LoanRecord } from "@workspace/api-client-react";
import { Page, PageHeader, Panel, Pill, ResponsiveTable, SkeletonRows, ErrorState, EmptyState, Seg, Options, Th, Td } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LoanForm } from "@/components/forms";
import { TablePaginationFooter, TableSearchBar } from "@/components/table-controls";
import { useToast } from "@/hooks/use-toast";
import { useRefresh } from "@/lib/use-refresh";
import { useAppRuntime } from "@/lib/settings-context";
import { currencyLabel, errMsg, fmtDate, LOAN_STATUSES, today } from "@/lib/format";
import { safeHref } from "@/lib/safe-url";
import { ArrivalClaims, type ArrivalClaim } from "@/features/loans/arrival-claims";
import { LoanParty } from "@/features/counterparties/identify-party";
import { PartyName } from "@/features/counterparties/party-name";

const NEXT: Record<string, string> = { requested: "approved", approved: "active", active: "returned" };

export default function Loans() {
  const { t, operator } = useAppRuntime();
  const canManageLoans = Boolean(operator?.permissions.canManageLoans);
  const [type, setType] = useState<"" | "loan_in" | "loan_out">("");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(false);
  const overdueOnly = new URLSearchParams(useSearch()).get("view") === "overdue";
  const [, navigate] = useLocation();
  const pg=usePages("loans",{loanType:type,status,view:overdueOnly?"overdue":""});
  const {pageItems:data,isLoading,isError,refetch}=pg;
  const { data: allLocations = [] } = useListLocations();
  const internalLocations = allLocations.filter((loc) => loc.locationType !== "external_loan");

  return (
    <Page>
      <PageHeader
        eyebrow={t("loanEyebrow")}
        title={t("loanTitle")}
        desc={t("loanDesc")}
        actions={
          canManageLoans ? (
            <Button onClick={() => setOpen(true)} data-testid="button-new-loan">
              <Plus className="me-1.5 h-4 w-4" /> {t("loanAddBtn")}
            </Button>
          ) : null
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Seg testid="filter-loan-type" value={type} onChange={(v) => setType(v as "" | "loan_in" | "loan_out")} options={[{ value: "", label: t("all") }, { value: "loan_out", label: t("loanOut") }, { value: "loan_in", label: t("loanIn") }]} />
        <select className="inp !w-44" value={status} onChange={(e) => setStatus(e.target.value)} data-testid="select-loan-status" aria-label={t("loanAnyStatus")}><Options blank={t("loanAnyStatus")} list={LOAN_STATUSES} /></select>
      </div>
      <div className="mb-3">
        <Button type="button" variant={overdueOnly ? "default" : "outline"} size="sm" aria-pressed={overdueOnly} onClick={() => navigate(overdueOnly ? "/loans" : "/loans?view=overdue")} data-testid="button-overdue-loans">{t("dashOverdueLoans")}</Button>
      </div>
      <Panel>
            <TableSearchBar query={pg.query} onChange={pg.setQuery} placeholder={say("Search loan number, object, or institution...")} total={pg.totalItems} />
        {isLoading ? <SkeletonRows /> : isError ? <ErrorState onRetry={() => refetch()} /> : !data?.length ? <EmptyState icon={<Handshake className="h-6 w-6" />} title={t("loanEmpty")} body="" action={canManageLoans ? <Button onClick={() => setOpen(true)}>{t("loanAddBtn")}</Button> : undefined} /> : (
          <div>

            <ResponsiveTable><table className="w-full"><thead className="border-b border-border bg-muted/40"><tr><Th>{t("loanColLoan")}</Th><Th>{t("object")}</Th><Th>{t("loanColInstitution")}</Th><Th>{t("loanColPeriod")}</Th><Th className="text-end">{t("loanColInsured")}</Th><Th>{t("status")}</Th><Th>{t("loanColWorkflow")}</Th></tr></thead>
              <tbody className="divide-y divide-border">{pg.pageItems.map((l) => <LoanRow key={l.id} l={l} canManageLoans={canManageLoans} internalLocations={internalLocations} />)}</tbody></table></ResponsiveTable>
            <TablePaginationFooter page={pg.page} totalPages={pg.totalPages} pageSize={pg.pageSize} totalItems={pg.totalItems} startIndex={pg.startIndex} endIndex={pg.endIndex} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} />
          </div>
        )}
      </Panel>
      {open && <LoanForm open onOpenChange={setOpen} />}
    </Page>
  );
}

function LoanRow({
  l,
  canManageLoans,
  internalLocations,
}: {
  l: LoanRecord;
  canManageLoans: boolean;
  internalLocations: Array<{ id: number; name: string; code: string }>;
}) {
  const { formatMoney, t, tEnum, operator } = useAppRuntime();
  const upd = useUpdateLoan();
  const { toast } = useToast();
  const refresh = useRefresh();
  const [detailOpen, setDetailOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [signOpen, setSignOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);

  const [signedStaff, setSignedStaff] = useState(operator?.user.fullName ?? "");
  const [signedCounterparty, setSignedCounterparty] = useState(l.contactName ?? "");
  const [signedAt, setSignedAt] = useState(() => today());
  const [docUrl, setDocUrl] = useState(l.agreementDocumentUrl ?? "");
  const [arrivalLocId, setArrivalLocId] = useState("");
  // No destination is assumed: a wrong default would record an object somewhere it is not.
  const [returnLocId, setReturnLocId] = useState("");
  const [openedAt, setOpenedAt] = useState<string>();

  const [editContactName, setEditContactName] = useState(l.contactName ?? "");
  const [editContactEmail, setEditContactEmail] = useState(l.contactEmail ?? "");
  const [editExhibition, setEditExhibition] = useState(l.exhibitionTitle ?? "");
  const [editInsurance, setEditInsurance] = useState(l.insuranceValueAed != null ? String(l.insuranceValueAed) : "");
  const [editAgreementUrl, setEditAgreementUrl] = useState(l.agreementDocumentUrl ?? "");
  const [editConditions, setEditConditions] = useState(l.specialConditions ?? "");
  const [editNotes, setEditNotes] = useState(l.notes ?? "");
  const [editAmendmentReason, setEditAmendmentReason] = useState("");

  const overdue = l.status === "active" && l.endDate < today();
  // Editing starts from the record as it is now, not as it was when the row first appeared.
  const startEditing = () => {
    setEditContactName(l.contactName ?? ""); setEditContactEmail(l.contactEmail ?? ""); setEditExhibition(l.exhibitionTitle ?? "");
    setEditInsurance(l.insuranceValueAed != null ? String(l.insuranceValueAed) : ""); setEditAgreementUrl(l.agreementDocumentUrl ?? "");
    setEditConditions(l.specialConditions ?? ""); setEditNotes(l.notes ?? ""); setEditAmendmentReason("");
    setOpenedAt((l as { updatedAt?: string }).updatedAt);
    setEditing(true);
  };
  const isTerminal = ["returned", "cancelled"].includes(l.status);
  // Receipts the server offers as the arrival of this loan, and those confirmed.
  const [claims, setClaims] = useState<ArrivalClaim[]>([]);
  const [claimed, setClaimed] = useState<number[]>([]);
  const set = (s: string, extra?: Record<string, unknown>) =>
    upd.mutate(
      { id: l.id, data: { status: s, ...(extra ?? {}) } },
      {
        onSuccess: () => {
          setSignOpen(false);
          setReturnOpen(false);
          refresh();
          toast({ title: `${l.loanNumber} : ${tEnum(s)}` });
        },
        onError: (e) => {
          setClaims((e as { data?: { receipts?: ArrivalClaim[] } }).data?.receipts ?? []);
          toast({ title: say("Status change failed"), description: errMsg(e), variant: "destructive" });
        },
      },
    );

  const saveEdit = () => {
    // MCM-073-03: Preserve exact decimal string precision (never convert via Number) and omit unchanged insuranceValueAed
    const initialIns = l.insuranceValueAed != null ? String(l.insuranceValueAed) : "";
    const trimmedIns = editInsurance.trim();
    const insuranceChanged = trimmedIns !== initialIns;
    upd.mutate(
      {
        id: l.id,
        data: {
          contactName: editContactName.trim() || null,
          contactEmail: editContactEmail.trim() || null,
          exhibitionTitle: editExhibition.trim() || null,
          expectedUpdatedAt: openedAt,
          ...(insuranceChanged ? { insuranceValueAed: trimmedIns === "" ? null : trimmedIns } : {}),
          ...(l.status === "active" && editAmendmentReason.trim() ? { amendmentReason: editAmendmentReason.trim() } : {}),
          agreementDocumentUrl: editAgreementUrl.trim() || null,
          specialConditions: editConditions.trim() || null,
          notes: editNotes.trim() || null,
        } as Record<string, unknown>,
      },
      {
        onSuccess: () => {
          setEditing(false);
          refresh();
          toast({ title: say("{loanNumber} updated", { loanNumber: l.loanNumber }) });
        },
        onError: (e) => toast({ title: say("Could not save loan"), description: errMsg(e), variant: "destructive" }),
      },
    );
  };

  const next = NEXT[l.status];
  const agreementHref = safeHref(l.agreementDocumentUrl);
  const insuranceHref = safeHref((l as { insuranceCertificateUrl?: string | null }).insuranceCertificateUrl);
  const facilityHref = safeHref((l as { facilityReportUrl?: string | null }).facilityReportUrl);

  return (
    <>
      <tr className="row-link cursor-pointer" onClick={() => { setEditing(false); setDetailOpen(true); }} data-testid={`row-loan-${l.id}`}>
        <Td className="whitespace-nowrap"><button type="button" className="min-h-11 font-mono text-xs text-accent underline-offset-4 hover:underline" dir="ltr">{l.loanNumber}</button><div className="eyebrow mt-0.5">{l.loanType === "loan_in" ? t("loanInward") : t("loanOutward")}</div></Td>
        <Td className="min-w-[160px]"><div onClick={(e) => e.stopPropagation()}><Link href={`/catalogue/${l.artworkId}`} className="font-display hover:underline">{l.artworkTitle}</Link><div className="whitespace-nowrap font-mono text-[11px] text-muted-foreground" dir="ltr">{l.accessionNumber}</div></div></Td>
        <Td className="min-w-[180px] text-sm"><PartyName loan={l} /><div className="text-xs text-muted-foreground">{l.exhibitionTitle}</div></Td>
        <Td className="whitespace-nowrap font-mono text-xs" dir="ltr">{fmtDate(l.startDate)}<div className={overdue ? "text-destructive" : "text-muted-foreground"}>{fmtDate(l.endDate)}</div></Td>
        <Td className="whitespace-nowrap text-end font-mono text-xs" dir="ltr">{formatMoney(l.insuranceValueAed, l.currency)}{l.courierRequired && <div className="flex justify-end gap-1 font-sans text-muted-foreground"><Truck className="h-3 w-3" />{t("loanCourier")}</div>}</Td>
        <Td className="whitespace-nowrap"><Pill value={overdue ? "overdue" : l.status} /></Td>
        <Td className="whitespace-nowrap">
          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
            {canManageLoans && next && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={upd.isPending}
                onClick={() => {
                  if (next === "active") {
                    if (!arrivalLocId && internalLocations[0]) setArrivalLocId(String(internalLocations[0].id));
                    setSignOpen(true);
                  } else if (next === "returned" && l.loanType === "loan_out") {
                    if (!returnLocId && internalLocations[0]) setReturnLocId(String(internalLocations[0].id));
                    setReturnOpen(true);
                  } else {
                    set(next);
                  }
                }}
                data-testid={`button-advance-loan-${l.id}`}
              >
                {next === "approved" ? say("Approve") : next === "active" ? say("Start loan") : say("Record return")}
                <ChevronRight className="ms-0.5 h-3 w-3 rtl:rotate-180" />
              </Button>
            )}
            {canManageLoans && !isTerminal && <button className="text-xs text-muted-foreground hover:text-destructive" disabled={upd.isPending} onClick={() => { if (window.confirm(t("loanCancelConfirm", { loan: l.loanNumber }))) set("cancelled"); }} data-testid={`button-cancel-loan-${l.id}`}>{t("cancel")}</button>}
            {isTerminal && <span className="eyebrow">{t("closed")}</span>}
            {!canManageLoans && !isTerminal && <span className="text-xs text-muted-foreground">{t("inNotAllowed")}</span>}
          </div>
        </Td>
      </tr>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto bg-card">
          <DialogHeader>
            <div className="flex items-center justify-between gap-2 pe-6">
              <div>
                <div className="eyebrow">{l.loanType === "loan_in" ? t("loanInward") : t("loanOutward")} : {l.loanNumber}</div>
                <DialogTitle className="mt-1 font-display text-2xl font-light">{l.institutionName}</DialogTitle>
              </div>
              {canManageLoans && !isTerminal && !editing && (
                <Button variant="outline" size="sm" onClick={startEditing} data-testid={`button-edit-loan-${l.id}`}>
                  <Pencil className="me-1.5 h-3.5 w-3.5" />{" "}{say("Edit")}</Button>
              )}
            </div>
            <DialogDescription>
              {l.artworkTitle} ({l.accessionNumber ?? `#${l.artworkId}`}) | {fmtDate(l.startDate)}{" "}{say("to")}{" "}{fmtDate(l.endDate)}
            </DialogDescription>
          </DialogHeader>

          {editing ? (
            <div className="grid gap-3 py-2 text-sm sm:grid-cols-2">
              <div>
                <label className="eyebrow mb-1 block">{say("Partner contact name")}</label>
                <input className="inp w-full" value={editContactName} onChange={(e) => setEditContactName(e.target.value)} />
              </div>
              <div>
                <label className="eyebrow mb-1 block">{say("Partner contact email")}</label>
                <input type="email" className="inp w-full" value={editContactEmail} onChange={(e) => setEditContactEmail(e.target.value)} />
              </div>
              <div>
                <label className="eyebrow mb-1 block">{say("Exhibition")}</label>
                <input className="inp w-full" value={editExhibition} onChange={(e) => setEditExhibition(e.target.value)} />
              </div>
              <div>
                <label className="eyebrow mb-1 block">{say("Insurance value (")}{currencyLabel(l.currency) || say("Currency unavailable")})</label>
                <input type="text" inputMode="decimal" dir="ltr" className="inp w-full font-mono" value={editInsurance} onChange={(e) => setEditInsurance(e.target.value)} />
              </div>
              {l.status === "active" && (
                <div className="sm:col-span-2">
                  <label className="eyebrow mb-1 block">{say("Active loan amendment reason (required for material changes)")}</label>
                  <input className="inp w-full" value={editAmendmentReason} onChange={(e) => setEditAmendmentReason(e.target.value)} placeholder={say("Signed insurer endorsement or registrar authorization reference...")} />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="eyebrow mb-1 block">{say("Agreement document URL")}</label>
                <input className="inp w-full" value={editAgreementUrl} onChange={(e) => setEditAgreementUrl(e.target.value)} placeholder="https://... or /api/media/..." />
              </div>
              <div className="sm:col-span-2">
                <label className="eyebrow mb-1 block">{say("Special conditions")}</label>
                <textarea className="inp w-full" rows={2} value={editConditions} onChange={(e) => setEditConditions(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <label className="eyebrow mb-1 block">{say("Notes")}</label>
                <textarea className="inp w-full" rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
              </div>
            </div>
          ) : (
            <div className="space-y-4 py-2 text-sm">
              <LoanParty loan={l} canManage={!!canManageLoans} />
              <div className="grid gap-3 rounded border border-border bg-muted/20 p-3.5 sm:grid-cols-2">
                <div><div className="eyebrow">{say("Status")}</div><div className="mt-1"><Pill value={overdue ? "overdue" : l.status} /></div></div>
                <div><div className="eyebrow">{say("Insured value")}</div><div className="mt-1 font-mono" dir="ltr">{formatMoney(l.insuranceValueAed, l.currency)}</div></div>
                <div><div className="eyebrow">{say("Exhibition")}</div><div className="mt-1">{l.exhibitionTitle || say("Not specified")}</div></div>
                <div><div className="eyebrow">{say("Courier")}</div><div className="mt-1">{l.courierRequired ? say("Required") : say("Not required")}</div></div>
                <div><div className="eyebrow">{say("Partner contact")}</div><div className="mt-1">{l.contactName || say("Not recorded")}</div></div>
                <div><div className="eyebrow">{say("Contact email")}</div><div className="mt-1 font-mono text-xs" dir="ltr">{l.contactEmail || say("Not recorded")}</div></div>
              </div>

              {(agreementHref || insuranceHref || facilityHref) && (
                <div className="space-y-1.5">
                  <div className="eyebrow">{say("Attached documents")}</div>
                  <div className="flex flex-wrap gap-2">
                    {agreementHref && (
                      <a href={agreementHref} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2.5 py-1 text-xs hover:border-accent">{say("Loan Agreement")}{" "}<ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {insuranceHref && (
                      <a href={insuranceHref} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2.5 py-1 text-xs hover:border-accent">{say("Insurance Certificate")}{" "}<ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {facilityHref && (
                      <a href={facilityHref} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2.5 py-1 text-xs hover:border-accent">{say("Facility Report")}{" "}<ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              <div>
                <div className="eyebrow">{say("Special conditions")}</div>
                <p className="mt-1 text-muted-foreground">{l.specialConditions || say("None recorded.")}</p>
              </div>
              <div>
                <div className="eyebrow">{say("Notes")}</div>
                <p className="mt-1 text-muted-foreground">{l.notes || say("None recorded.")}</p>
              </div>
            </div>
          )}

          <DialogFooter>
            {editing ? (
              <>
                <Button variant="outline" onClick={() => setEditing(false)}>{say("Cancel")}</Button>
                <Button disabled={upd.isPending} onClick={saveEdit} data-testid={`button-save-loan-${l.id}`}>
                  {upd.isPending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}{say("Save changes")}</Button>
              </>
            ) : (
              <Button variant="outline" onClick={() => setDetailOpen(false)}>{say("Close")}</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={signOpen} onOpenChange={setSignOpen}>
        <DialogContent className="max-w-md bg-card">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-light">{say("Signed Loan Agreement ({loanNumber})", { loanNumber: l.loanNumber })}</DialogTitle>
            <DialogDescription>{say("Record the executed agreement details before activating")}{" "}{l.loanType === "loan_in" ? say("and receiving") : say("and dispatching")} {l.artworkTitle} ({l.institutionName}).
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2 text-sm">
            <div>
              <label className="eyebrow mb-1 block">{say("Signed by institution staff")}</label>
              <input className="inp w-full" value={signedStaff} onChange={(e) => setSignedStaff(e.target.value)} placeholder={say("Registrar or Director")} />
            </div>
            <div>
              <label className="eyebrow mb-1 block">{say("Signed by counterparty ({institutionName})", { institutionName: l.institutionName })}</label>
              <input className="inp w-full" value={signedCounterparty} onChange={(e) => setSignedCounterparty(e.target.value)} placeholder={say("Counterparty signatory")} />
            </div>
            <div>
              <label className="eyebrow mb-1 block">{say("Agreement signed date")}</label>
              <input type="date" className="inp w-full" value={signedAt} onChange={(e) => setSignedAt(e.target.value)} />
            </div>
            {l.loanType === "loan_in" && (
              <div>
                <label className="eyebrow mb-1 block">{say("Internal arrival / deposit location")}</label>
                <select className="inp w-full" value={arrivalLocId} onChange={(e) => setArrivalLocId(e.target.value)}>
                  <option value="">{say("Select internal location...")}</option>
                  {internalLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>{locationLabel(loc)}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <ArrivalClaims claims={claims} claimed={claimed} onChange={setClaimed} />
              <label className="eyebrow mb-1 block">{say("Agreement document URL (optional)")}</label>
              <input className="inp w-full" value={docUrl} onChange={(e) => setDocUrl(e.target.value)} placeholder="https://... or /api/media/..." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSignOpen(false)}>{say("Cancel")}</Button>
            <Button
              disabled={upd.isPending || !signedAt || !signedStaff.trim() || !signedCounterparty.trim() || (l.loanType === "loan_in" && !arrivalLocId)}
              onClick={() =>
                set("active", {
                  agreementSignedByStaff: signedStaff.trim(),
                  agreementSignedByCounterparty: signedCounterparty.trim(),
                  agreementSignedAt: signedAt,
                  agreementDocumentUrl: docUrl.trim() || null,
                  ...(l.loanType === "loan_in" && arrivalLocId ? { arrivalLocationId: Number(arrivalLocId) } : {}),
                  ...(claimed.length ? { adoptReceiptIds: claimed } : {}),
                })
              }
            >
              {upd.isPending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}{say("Confirm & Activate Loan")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={returnOpen} onOpenChange={setReturnOpen}>
        <DialogContent className="max-w-md bg-card">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-light">{say("Receive Loan Return ({loanNumber})", { loanNumber: l.loanNumber })}</DialogTitle>
            <DialogDescription>{say("Select the internal institutional location where {artworkTitle} is being received from {institutionName}.", { artworkTitle: l.artworkTitle, institutionName: l.institutionName })}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2 text-sm">
            <div>
              <label className="eyebrow mb-1 block">{say("Receiving internal location")}</label>
              <select className="inp w-full" value={returnLocId} onChange={(e) => setReturnLocId(e.target.value)}>
                <option value="">{say("Select internal location...")}</option>
                {internalLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>{locationLabel(loc)}</option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReturnOpen(false)}>{say("Cancel")}</Button>
            <Button
              disabled={upd.isPending || !returnLocId}
              onClick={() => set("returned", { returnLocationId: Number(returnLocId) })}
            >
              {upd.isPending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}{say("Confirm Physical Return")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
