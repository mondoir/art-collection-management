import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { gapYears, overlaps } from "../../../../../lib/provenance.mjs";
import { certaintyLabel, listProvenance, methodLabel, moveEntry, removeEntry, type ProvenanceEntry } from "./api";
import { ProvenanceForm } from "./entry-form";

/** What the dates say about an entry and the ones above it. Nothing is refused: sources disagree. */
function Notices({ earlier, entry }: { earlier: ProvenanceEntry[]; entry: ProvenanceEntry }) {
  const previous = earlier.at(-1);
  const gap = previous && gapYears(previous, entry);
  return (
    <>
      {gap && <li className="py-2 font-medium text-destructive" data-testid="text-provenance-gap">{gap.from === gap.to ? say("Gap: nobody is recorded for {year}.", { year: gap.from }) : say("Gap: nobody is recorded from {from} to {to}.", gap)}</li>}
      {earlier.some((other) => overlaps(other, entry)) && <li className="py-2 font-medium text-destructive" data-testid="text-provenance-overlap">{say("Check the dates: the next entry overlaps an earlier one.")}</li>}
    </>
  );
}

/** Who has owned the object, oldest first, with the years nobody can account for. */
export function ArtworkProvenance({ artworkId }: { artworkId: number }) {
  const can = useAppRuntime().operator?.permissions.canMutateCatalogue;
  const [editing, setEditing] = useState<ProvenanceEntry | "new" | null>(null);
  const client = useQueryClient();
  const list = useQuery({ queryKey: ["provenance", artworkId], queryFn: () => listProvenance(artworkId) });
  const changed = () => client.invalidateQueries({ queryKey: ["provenance", artworkId] });
  const move = useMutation({ mutationFn: (v: { id: number; direction: "earlier" | "later" }) => moveEntry(artworkId, v.id, v.direction), onSuccess: changed });
  const remove = useMutation({ mutationFn: (id: number) => removeEntry(artworkId, id), onSuccess: changed });
  const rows = list.data ?? [];
  const busy = move.isPending || remove.isPending;
  const failed = list.error ?? move.error ?? remove.error;
  return (
    <Panel title={say("Ownership history")}>
      <div className="space-y-3 p-5 text-sm">
        <ol className="divide-y divide-border">
          {rows.map((entry, i) => (
            <Fragment key={entry.id}>
              <Notices earlier={rows.slice(0, i)} entry={entry} />
              <li className="flex flex-wrap items-start justify-between gap-2 py-2" data-testid={`row-provenance-${entry.id}`}>
                <span className="min-w-0 flex-1 break-words">
                  <span className="eyebrow me-2">{methodLabel(entry.method)}</span>
                  {entry.authorityId
                    ? <Link href={`/authorities/${entry.authorityId}`} className="underline"><bdi>{entry.ownerName}</bdi></Link>
                    : <bdi className="font-medium">{entry.ownerName || say("Owner not known")}</bdi>}
                  <span className="block text-muted-foreground">
                    <bdi dir="ltr">{entry.dateFrom ?? "?"} → {entry.dateTo ?? "?"}</bdi>
                    {entry.place && <> · <bdi>{entry.place}</bdi></>} · {certaintyLabel(entry.certainty)}
                    {entry.isPublic && <> · {say("In exports")}</>}
                  </span>
                  <span className="block text-muted-foreground">{entry.restricted ? say("Source not shown to your role") : entry.source ? <>{say("Source")}: <bdi>{entry.source}</bdi></> : say("No source recorded")}</span>
                  {entry.note && <span className="block text-muted-foreground"><bdi>{entry.note}</bdi></span>}
                </span>
                {can && (
                  <span className="flex flex-wrap gap-1">
                    <Button variant="outline" size="sm" className="min-h-11" disabled={busy || i === 0} onClick={() => move.mutate({ id: entry.id, direction: "earlier" })}>{say("Move up")}</Button>
                    <Button variant="outline" size="sm" className="min-h-11" disabled={busy || i === rows.length - 1} onClick={() => move.mutate({ id: entry.id, direction: "later" })}>{say("Move down")}</Button>
                    <Button variant="outline" size="sm" className="min-h-11" onClick={() => setEditing(entry)}>{say("Edit")}</Button>
                    <Button variant="outline" size="sm" className="min-h-11" disabled={busy} onClick={() => { if (window.confirm(say("Remove this entry from the ownership history?"))) remove.mutate(entry.id); }}>{say("Remove")}</Button>
                  </span>
                )}
              </li>
            </Fragment>
          ))}
          {list.data && !rows.length && <li className="text-muted-foreground">{say("No entries yet. The provenance text above is kept as written.")}</li>}
        </ol>
        {can && !editing && <Button className="min-h-11" onClick={() => setEditing("new")} data-testid="button-add-provenance">{say("Add entry")}</Button>}
        {editing && (
          <ProvenanceForm key={editing === "new" ? "new" : editing.id} artworkId={artworkId} entry={editing === "new" ? null : editing}
            onSaved={async () => { setEditing(null); await changed(); }} onCancel={() => setEditing(null)} />
        )}
        {failed ? <p role="alert" className="text-destructive">{errMsg(failed)}</p> : null}
      </div>
    </Panel>
  );
}
