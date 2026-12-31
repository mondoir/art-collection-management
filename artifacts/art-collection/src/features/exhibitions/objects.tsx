import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorState, Field, Panel, SkeletonRows } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { ArtworkSelect } from "@/features/paging/artwork-select";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { addObject, listObjects, removeObject, type ObjectEntry } from "./api";
import { EntryRecords } from "./records";

const PAGE = 100;

/** The object list of one exhibition. */
export function ObjectList({ exhibitionId, can }: { exhibitionId: number; can: boolean }) {
  const [offset, setOffset] = useState(0);
  const [artworkId, setArtworkId] = useState("");
  const [catalogueNumber, setCatalogueNumber] = useState("");
  const [note, setNote] = useState("");
  const [leaving, setLeaving] = useState<number | null>(null);
  const client = useQueryClient();
  const changed = () => client.invalidateQueries({ queryKey: ["exhibitions"] });
  const list = useQuery({ queryKey: ["exhibitions", "objects", exhibitionId, offset], queryFn: () => listObjects(exhibitionId, offset) });
  const add = useMutation({
    mutationFn: () => addObject(exhibitionId, { artworkId: Number(artworkId), catalogueNumber, note }),
    onSuccess: async () => { setArtworkId(""); setCatalogueNumber(""); setNote(""); await changed(); },
  });
  const remove = useMutation({ mutationFn: (entryId: number) => removeObject(exhibitionId, entryId), onSuccess: async () => { setLeaving(null); setOffset(0); await changed(); } });
  const total = list.data?.total ?? 0;
  const failed = add.error ?? remove.error;
  const name = (entry: ObjectEntry) => <><bdi className="font-mono">{entry.number}</bdi> <bdi>{entry.title}</bdi></>;
  return (
    <Panel title={say("Object list: {count}", { count: total })}>
      <div className="space-y-3 p-5 text-sm">
        {list.isLoading ? <SkeletonRows rows={3} /> : list.isError ? <ErrorState onRetry={() => void list.refetch()} error={list.error} /> : (
          <ul className="divide-y divide-border">
            {list.data!.items.map((entry) => (
              <li key={entry.id} className="py-3" data-testid={`row-entry-${entry.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 break-words">
                    {entry.catalogueNumber && <span className="eyebrow me-2">{say("No.")} <bdi>{entry.catalogueNumber}</bdi></span>}
                    {entry.archived ? <span>{name(entry)} · {say("Archived")}</span> : <Link href={`/catalogue/${entry.artworkId}`} className="underline">{name(entry)}</Link>}
                    <span className="block text-muted-foreground"><bdi>{entry.maker}</bdi></span>
                    {entry.note && <span className="block whitespace-pre-line"><bdi>{entry.note}</bdi></span>}
                  </div>
                  {can && (leaving === entry.id ? (
                    <span className="flex flex-wrap gap-2">
                      <Button variant="destructive" size="sm" className="min-h-11" disabled={remove.isPending} onClick={() => remove.mutate(entry.id)} data-testid="button-confirm-remove">{say("Confirm removal")}</Button>
                      <Button variant="outline" size="sm" className="min-h-11" onClick={() => setLeaving(null)}>{say("Cancel")}</Button>
                    </span>
                  ) : <Button variant="outline" size="sm" className="min-h-11" onClick={() => setLeaving(entry.id)}>{say("Remove from list")}</Button>)}
                </div>
                <EntryRecords exhibitionId={exhibitionId} entry={entry} can={can} />
              </li>
            ))}
            {!total && <li className="text-muted-foreground">{say("No objects are on the list yet.")}</li>}
          </ul>
        )}
        {total > PAGE && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" className="min-h-11" disabled={!offset} onClick={() => setOffset(offset - PAGE)}>{say("Previous")}</Button>
            <bdi>{offset + 1}–{Math.min(offset + PAGE, total)} / {total}</bdi>
            <Button variant="outline" className="min-h-11" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>{say("Next")}</Button>
          </div>
        )}
        {can && (
          <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
            <Field label={say("Object to add")}><ArtworkSelect value={artworkId} onChange={setArtworkId} /></Field>
            <Field label={say("Exhibition catalogue number")}><input className="inp min-h-11" value={catalogueNumber} maxLength={50} onChange={(e) => setCatalogueNumber(e.target.value)} /></Field>
            <Field label={say("Note")}><input className="inp min-h-11" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="self-end"><Button className="min-h-11" disabled={!artworkId || add.isPending} onClick={() => add.mutate()} data-testid="button-add-object">{say("Add to list")}</Button></div>
          </div>
        )}
        {failed ? <p role="alert" className="text-destructive">{errMsg(failed)}</p> : null}
      </div>
    </Panel>
  );
}
