import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { CheckCircle2, Circle } from "lucide-react";
import { ArtworkForm, ConditionForm, EntryExitForm, LocationForm, MovementForm, ValuationForm } from "@/components/forms";
import { Page, PageHeader, Panel, Seg, SkeletonRows } from "@/components/kit";
import { apiJson } from "@/components/system-ops/types";
import { Button } from "@/components/ui/button";
import { ArtworkSelect } from "@/features/paging/artwork-select";
import { OpenList, Outstanding } from "@/features/intake/open-list";
import { EvidenceReview } from "@/features/intake/evidence-review";
import { intakeSteps, type Evidence, type IntakeForm, type Track } from "@/features/intake/steps";
import { errMsg } from "@/lib/format";
import { say } from "@/lib/i18n/phrase";
import { useKeepInRange } from "@/features/paging/keep-in-range";
import { useAppRuntime } from "@/lib/settings-context";

const MEMBERS = 50;

export default function IntakeWorkflow() {
  const { t, operator } = useAppRuntime();
  const [, navigate] = useLocation();
  // The object and the track live in the address, so a reload or a later visit resumes them.
  const search = new URLSearchParams(useSearch());
  const track: Track = search.get("track") === "backlog" ? "backlog" : "arrival";
  const item = Number(search.get("item")) || null;
  const [form, setForm] = useState<IntakeForm | null>(null);
  const receipt = Number(search.get("receipt")) || null;
  const members = Number(search.get("members")) || 1;
  const choose = (next: number | null, nextTrack: Track = track, nextReceipt: number | null = null, page = 1) =>
    navigate(`/intake?track=${nextTrack}${next ? `&item=${next}` : ""}${next && nextReceipt ? `&receipt=${nextReceipt}` : ""}${next && page > 1 ? `&members=${page}` : ""}`, { replace: true });

  const evidence = useQuery({ queryKey: ["intake-item", item, track, receipt, members], queryFn: () => apiJson<Evidence>(`/intake/items/${item}?track=${track}&receipt=${receipt ?? ""}&members=${members}`), enabled: item !== null, retry: false, staleTime: 0, gcTime: 0 });
  const data = item === null ? undefined : evidence.data;
  useKeepInRange(members, data ? Math.ceil(data.receiptTotal / MEMBERS) : null, (page) => choose(item, track, receipt, page));
  const steps = intakeSteps(track, data);
  const required = steps.filter((s) => !s.optional);
  const [saved, setSaved] = useState(0);
  const close = (next: boolean) => {
    if (next) return;
    setForm(null);
    // Closing a form proves nothing. Ask the server what was saved.
    setSaved((n) => n + 1);
    if (item !== null) void evidence.refetch();
  };
  const shared = { open: true, onOpenChange: close } as const;

  return (
    <Page>
      <PageHeader eyebrow={t("intakeEyebrow")} title={t("intakeTitle")} desc={t("intakeDesc")} />
      <div className="mb-5">
        <Seg
          testid="select-intake-track"
          value={track}
          onChange={(v) => choose(null, v as Track)}
          options={[
            { value: "arrival", label: t("inArrival") },
            { value: "backlog", label: t("inBacklog") },
          ]}
        />
      </div>

      <Panel title={t("inObject")} className="mb-5">
        <div className="space-y-3 p-5 text-sm">
          {item === null ? (
            <>
              <p className="text-muted-foreground">{t(track === "arrival" ? "inStartArrival" : "inStartBacklog")}</p>
              <ArtworkSelect value="" onChange={(v) => choose(Number(v) || null)} />
              <OpenList key={`${track}-${saved}`} track={track} onChoose={choose} />
              {operator?.permissions.canManageLoans && track === "arrival" && <EvidenceReview />}
            </>
          ) : evidence.isError ? (
            <div role="alert" className="space-y-2">
              <p>{errMsg(evidence.error)}</p>
              {(evidence.error as { code?: string }).code === "RECEIPT_NOT_FOR_OBJECT" && (
                <Button type="button" className="me-2 min-h-11" onClick={() => choose(item, track)} data-testid="button-current-arrival">{say("Show the object's current arrival")}</Button>
              )}
              <Button type="button" variant="outline" onClick={() => void evidence.refetch()}>{t("retry")}</Button>
              <Button type="button" variant="outline" className="ms-2" onClick={() => choose(null)}>{t("inAnother")}</Button>
            </div>
          ) : !data ? (
            <SkeletonRows rows={1} />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p data-testid="text-intake-item">
                <Link href={`/catalogue/${data.item.id}`} className="font-mono font-semibold text-primary underline" dir="ltr">{data.item.number}</Link>
                <span className="ms-2">{data.item.title}</span>
              </p>
              <p role="status" data-testid="text-intake-progress">
                {t("inProgress", { done: required.filter((s) => s.done).length, total: required.length })}
              </p>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => choose(null)}>{t("inAnother")}</Button>
            </div>
          )}
        </div>
      </Panel>

      {data?.earlierCondition && <p role="note" className="mb-3 text-sm text-muted-foreground">{t("inEarlierReport", { date: data.earlierCondition.date })}</p>}
      {data?.entry && !data.entry.open && <p role="note" className="mb-3 text-sm text-muted-foreground">{t("inArrivalEnded", { reference: data.entry.reference })}</p>}
      {data && data.receiptTotal > 1 && (
        <Panel title={t("inSameReceipt")} className="mb-5">
          <ul className="divide-y divide-border px-5 py-2 text-sm">
            {data.receiptItems.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal" aria-current={row.id === item ? "true" : undefined} onClick={() => choose(row.id, track, row.receiptId, members)} data-testid={`button-item-${row.id}`}>
                  <span className="font-mono text-xs" dir="ltr">{row.number}</span>
                  <span className="ms-2 min-w-0 break-words text-start">{row.title}</span>
                </Button>
                <Outstanding steps={row.outstanding} />
              </li>
            ))}
          </ul>
          {data.receiptTotal > MEMBERS && (
            <div className="flex items-center gap-2 px-5 pb-4 text-sm">
              <Button type="button" variant="outline" className="min-h-11" disabled={members <= 1} onClick={() => choose(item, track, receipt, members - 1)}>{t("previousPage")}</Button>
              <span dir="ltr">{members} / {Math.ceil(data.receiptTotal / MEMBERS)}</span>
              <Button type="button" variant="outline" className="min-h-11" disabled={members >= Math.ceil(data.receiptTotal / MEMBERS)} onClick={() => choose(item, track, receipt, members + 1)}>{t("nextPage")}</Button>
            </div>
          )}
        </Panel>
      )}

      {/* Nothing is said about steps of an object that could not be read. */}
      <ol className="space-y-3" hidden={item !== null && evidence.isError}>
        {steps.map((step, index) => {
          const allowed = Boolean(operator?.permissions?.[step.permission]);
          const restricted = step.restricted || (!allowed && step.permission === "canViewValuations");
          const blocked = step.needsItem && !data;
          const note = restricted ? t("inRestricted") : step.done ? step.proof : blocked ? t("inBlocked") : !allowed ? t("inNotAllowed") : step.earlierTick ? t("inEarlierTick") : null;
          return (
            <li key={step.key}>
              <Panel className="p-5">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between" data-testid={`step-${step.key}`} data-done={step.done}>
                  <div className="flex items-start gap-3">
                    {step.done ? <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden="true" /> : <Circle className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                    <div>
                      <h2 className="font-display text-lg">
                        {index + 1}. {t(step.title)}
                      </h2>
                      <p className="max-w-2xl text-sm text-muted-foreground">{t(step.desc)}</p>
                      <p className="mt-1 text-xs">
                        <span className="font-medium">{t(step.done ? "sysStepDone" : "sysStepOpen")}</span>
                        {" · "}
                        {t(step.optional ? "optional" : "required")}
                        {note && <span className="text-muted-foreground"> · {note}</span>}
                      </p>
                    </div>
                  </div>
                  {allowed && !blocked && !restricted && (
                    <div className="shrink-0">
                      {step.href ? (
                        <Link href={step.href} className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm font-medium hover:border-accent" data-testid={`button-step-${step.key}`}>
                          {t(step.action)}
                        </Link>
                      ) : step.form && !(step.once && step.done) ? (
                        <Button variant={step.done ? "outline" : "default"} className="min-h-11" onClick={() => setForm(step.form!)} data-testid={`button-step-${step.key}`}>
                          {t(step.action)}
                        </Button>
                      ) : null}
                    </div>
                  )}
                </div>
              </Panel>
            </li>
          );
        })}
      </ol>

      {form === "entry" && <EntryExitForm {...shared} defaultType="entry" artworkId={item ?? undefined} onCreated={(id) => choose(id)} />}
      {form === "location" && <LocationForm {...shared} />}
      {/* A found item is not thereby verified: the person ticks that in the form. */}
      {form === "record" && <ArtworkForm {...shared} defaultStatus="in_storage" onCreated={(id) => choose(id)} />}
      {form === "movement" && <MovementForm {...shared} artworkId={item ?? undefined} />}
      {form === "condition" && <ConditionForm {...shared} artworkId={item ?? undefined} />}
      {form === "valuation" && <ValuationForm {...shared} artworkId={item ?? undefined} />}
    </Page>
  );
}
