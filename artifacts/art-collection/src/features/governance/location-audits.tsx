import { locationLabel, locationName } from "@/lib/location-label";
import { say } from "@/lib/i18n/phrase";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useListLocations } from "@workspace/api-client-react";
import { ClipboardCheck } from "lucide-react";
import { Field } from "@/components/kit";
import { TablePaginationFooter } from "@/components/table-controls";
import { apiJson } from "@/components/system-ops/types";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAction } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import { resolveScan } from "@/features/labels/api";
import { Scanner } from "@/features/labels/scanner";
import { usePages } from "@/features/paging/use-pages";
import { purgeDrafts, readDraft, writeDraft } from "@/lib/drafts";
import { fmtDate, errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

type Mark = "found" | "missing";
type Draft = { locationId: string; marks: Record<string, Mark>; reason: string; inventory: string };
const NAME = "location-count";
const EMPTY: Draft = { locationId: "", marks: {}, reason: "", inventory: "" };

/** A count in progress. Nothing is found or missing until someone says so. */
function Count({ scope }: { scope: string }) {
  const [draft, set] = useState<Draft>(() => ({ ...EMPTY, ...readDraft<Draft>(scope, NAME) }));
  const save = (next: Draft) => {
    set(next);
    writeDraft(scope, NAME, next.locationId ? next : null);
  };
  // Another person's marks are never taken over.
  useEffect(() => purgeDrafts(scope), [scope]);
  // The list of objects as it stands now. The draft remembers the one it was made against.
  const inventory = useQuery({
    queryKey: ["location-inventory", draft.locationId],
    queryFn: () => apiJson<{ fingerprint: string; ids: number[] }>(`/location-audits/inventory?locationId=${draft.locationId}`),
    enabled: !!draft.locationId,
    staleTime: 0,
  });
  const now = inventory.data;
  useEffect(() => {
    if (now && draft.locationId && !draft.inventory) save({ ...draft, inventory: now.fingerprint });
  }, [now, draft.inventory, draft.locationId]);
  const moved = Boolean(now && draft.inventory && now.fingerprint !== draft.inventory);
  const review = () => {
    const here = new Set(now!.ids.map(String));
    save({ ...draft, inventory: now!.fingerprint, marks: Object.fromEntries(Object.entries(draft.marks).filter(([id]) => here.has(id))) });
  };
  const leave = () => !Object.keys(draft.marks).length || window.confirm(say("Discard the marks made so far?"));
  const { data: locations = [] } = useListLocations();
  const pg = usePages("artworks", { locationId: Number(draft.locationId) }, !!draft.locationId);
  const { toast } = useToast();
  const client = useQueryClient();
  const marked = (mark: Mark) => Object.keys(draft.marks).filter((id) => draft.marks[id] === mark).map(Number);
  const reviewed = Object.keys(draft.marks).length;
  const left = Math.max(0, pg.totalItems - reviewed);
  const record = useMutation({
    mutationFn: () => apiJson("/location-audits", { method: "POST", body: JSON.stringify({ locationId: Number(draft.locationId), foundArtworkIds: marked("found"), missingArtworkIds: marked("missing"), partialReason: draft.reason, inventory: draft.inventory }) }),
    onError: () => void inventory.refetch(),
    onSuccess: async () => {
      save(EMPTY);
      toast({ title: say("Count recorded"), description: say("A second person can now verify it.") });
      await client.invalidateQueries();
    },
  });
  const mark = (id: number, value: Mark | "") => {
    const marks = { ...draft.marks };
    if (value) marks[id] = value;
    else delete marks[id];
    save({ ...draft, marks });
  };
  // Scans arrive faster than a draft re-renders, so each mark builds on the latest one.
  const latest = useRef(draft);
  latest.current = draft;
  const [scanned, setScanned] = useState("");
  const sight = async (code: string) => {
    try {
      const object = (await resolveScan(code)).matches.find((m) => m.type === "object");
      if (!object) return setScanned(say("Nothing matches {code}", { code }));
      if (!inventory.data?.ids.includes(object.id)) return setScanned(say("{number} is not recorded at this location. Note it, and move it once you have checked.", { number: object.number }));
      const next = { ...latest.current, marks: { ...latest.current.marks, [object.id]: "found" as const } };
      latest.current = next;
      save(next);
      setScanned(say("{number} marked as sighted", { number: object.number }));
    } catch (error) {
      setScanned(errMsg(error));
    }
  };
  return (
    <div className="space-y-3 rounded border border-border bg-muted/20 p-4 text-sm">
      <Field label={say("Location to count")}>
        <select className="inp" value={draft.locationId} onChange={(e) => leave() && save({ ...EMPTY, locationId: e.target.value })} data-testid="select-audit-location">
          <option value="">{say("Choose a location...")}</option>
          {locations.map((l) => <option key={l.id} value={l.id}>{locationLabel(l)}</option>)}
        </select>
      </Field>
      {draft.locationId && (pg.isLoading ? <p>{say("Loading...")}</p> : pg.isError ? <Button variant="outline" onClick={() => pg.refetch()}>{say("Retry")}</Button> : (
        <>
          <p role="status" data-testid="text-audit-progress">{say("{reviewed} of {totalItems} reviewed · {length} missing · {left} not reviewed", { reviewed: reviewed, totalItems: pg.totalItems, length: marked("missing").length, left: left })}</p>
          {moved && (
            <div role="alert" className="space-y-2 rounded border border-destructive/40 p-3">
              <p>{say("The objects at this location changed while you were counting. Check the list again before recording.")}</p>
              <Button type="button" variant="outline" className="min-h-11" onClick={review} data-testid="button-review-inventory">{say("Use the current list")}</Button>
            </div>
          )}
          <Scanner onCode={(code) => void sight(code)} />
          <p role="status" className="text-muted-foreground" data-testid="text-audit-scanned">{scanned}</p>
          <ul className="divide-y divide-border">
            {pg.pageItems.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0"><bdi className="font-mono text-xs">{o.accessionNumber ?? o.objectNumber}</bdi> {o.title}</span>
                <select className="inp !w-40" aria-label={say("Result for {title}", { title: o.title })} value={draft.marks[o.id] ?? ""} onChange={(e) => mark(o.id, e.target.value as Mark | "")}>
                  <option value="">{say("Not reviewed")}</option>
                  <option value="found">{say("Sighted")}</option>
                  <option value="missing">{say("Missing")}</option>
                </select>
              </li>
            ))}
          </ul>
          <TablePaginationFooter {...pg} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} />
          {left > 0 && (
            <Field label={say("Reason for a partial count")} help={say("Objects not reviewed are left as they are. They are not counted as missing.")}>
              <input className="inp" value={draft.reason} onChange={(e) => save({ ...draft, reason: e.target.value })} data-testid="input-partial-reason" />
            </Field>
          )}
          {record.error && <p role="alert" className="text-destructive">{errMsg(record.error)}</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={record.isPending || !draft.inventory || moved || !reviewed || (left > 0 && !draft.reason.trim())} onClick={() => record.mutate()} data-testid="button-record-audit">{say("Record count")}</Button>
            <Button variant="outline" onClick={() => leave() && save(EMPTY)}>{say("Discard draft")}</Button>
          </div>
        </>
      ))}
    </div>
  );
}

export function LocationAudits({ list }: { list: ReturnType<typeof usePages<"location-audits">> }) {
  const { operator } = useAppRuntime();
  const may = Boolean(operator?.permissions.canMutateCatalogue);
  const { ask, dialog } = useAction();
  // The server refuses self-verification, so it is not offered.
  const own = (count: object) => (count as { conductedByUserId?: number }).conductedByUserId === operator?.user.id;
  return (
    <>
      <RegisterPanel
        title={say("Physical location counts")} eyebrow={say("Verified by a second person")} list={list} icon={<ClipboardCheck className="h-6 w-6" />}
        empty={[say("No counts recorded"), say("Count one room or gallery at a time.")]} newLabel="" extra={may ? <Count scope={operator!.draftScope!} /> : undefined}
      >
        {list.pageItems.map((u) => {
          const open = u.discrepancyStatus !== "none" && u.discrepancyStatus !== "resolved";
          const more = u as typeof u & { unexpectedNotes?: string; resolutionNotes?: string };
          return (
            <RegisterRow key={u.id} status={u.discrepancyStatus === "none" ? "healthy" : u.discrepancyStatus === "resolved" ? "resolved" : "attention"}
              statusLabel={u.discrepancyStatus === "none" ? say("No discrepancies") : say("Discrepancy {discrepancyStatus}", { discrepancyStatus: u.discrepancyStatus })}
              meta={<bdi>{u.auditNumber} · {fmtDate(u.auditDate)}</bdi>} title={u.locationName ? locationName(u.locationName) : u.locationName}
              detail={[say("Counted by {conductedBy}. {value}. {foundCount} of {expectedCount} reviewed objects found.", { conductedBy: u.conductedBy, value: u.verifiedBy ? say("Verified by {verifiedBy}", { verifiedBy: u.verifiedBy }) : say("Awaiting a second person"), foundCount: u.foundCount, expectedCount: u.expectedCount }), more.unexpectedNotes, more.resolutionNotes && say("Resolution: {resolutionNotes}", { resolutionNotes: more.resolutionNotes })].filter(Boolean).join("\n")}>
              {may && !u.verifiedBy && own(u) && <p className="text-xs text-muted-foreground">{say("You made this count, so someone else has to verify it.")}</p>}
              {may && !u.verifiedBy && !own(u) && (
                <Button size="sm" variant="outline" onClick={() => ask({ title: say("Verify {auditNumber}", { auditNumber: u.auditNumber }), desc: say("You confirm this count. Sighted objects are marked verified and missing ones unverified."), submit: say("Verify count"), path: `/location-audits/${u.id}`, body: () => ({ verify: true }), done: say("Verified {auditNumber}", { auditNumber: u.auditNumber }) })}>{say("Verify")}</Button>
              )}
              {may && u.verifiedBy && open && (
                <Button size="sm" variant="outline" onClick={() => ask({ title: say("Resolve {auditNumber}", { auditNumber: u.auditNumber }), desc: say("Say how the difference was explained. A resolved count cannot be changed."), submit: say("Resolve"), path: `/location-audits/${u.id}`, fields: [{ key: "resolutionNotes", label: say("Resolution"), type: "textarea", required: true }], body: (v) => ({ ...v, discrepancyStatus: "resolved" }), done: say("Discrepancy resolved") })}>{say("Resolve")}</Button>
              )}
            </RegisterRow>
          );
        })}
      </RegisterPanel>
      {dialog}
    </>
  );
}
