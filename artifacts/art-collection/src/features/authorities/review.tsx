import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorState, Panel, SkeletonRows } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { linkMakers, nameOf, reviewTexts, reviewWorks, type Authority, type ReviewText } from "./api";
import { AuthorityPicker } from "./picker";
import { RecordForm } from "./record-form";

/** One artist text at a time: choose the record, check the works, then link. */
function Match({ entry }: { entry: ReviewText }) {
  const [record, setRecord] = useState<Authority | null>(null);
  const [creating, setCreating] = useState(false);
  const [skipped, setSkipped] = useState<number[]>([]);
  const client = useQueryClient();
  const { toast } = useToast();
  const works = useQuery({ queryKey: ["authorities", "review-works", entry.text], queryFn: () => reviewWorks(entry.text) });
  const chosen = (works.data ?? []).filter((w) => !skipped.includes(w.id)).map((w) => w.id);
  const link = useMutation({
    mutationFn: () => linkMakers(entry.text, record!.id, chosen),
    onSuccess: async ({ linked }) => {
      toast({ title: say("Works linked: {count}", { count: linked }) });
      await client.invalidateQueries({ queryKey: ["authorities"] });
    },
    onError: () => void works.refetch(),
  });
  return (
    <div className="space-y-3 border-t border-border pt-3">
      {entry.suggestions.length > 0 && !record && (
        <div className="space-y-1">
          <p className="text-muted-foreground">{say("Same spelling on file. Check before choosing.")}</p>
          <div className="flex flex-wrap gap-2">{entry.suggestions.map((s) => <Button key={s.id} variant="outline" className="h-auto min-h-11 whitespace-normal" onClick={() => setRecord(s)}>{nameOf(s)}</Button>)}</div>
        </div>
      )}
      <AuthorityPicker label={say("Maker")} kinds={["person", "organisation"]} value={record} onChange={setRecord} />
      {!record && <Button variant="outline" className="min-h-11" onClick={() => setCreating(true)} data-testid="button-new-maker">{say("Record a new maker")}</Button>}
      {works.isLoading ? <SkeletonRows rows={2} /> : works.isError ? <ErrorState onRetry={() => void works.refetch()} /> : (
        <ul>
          {works.data!.map((work) => (
            <li key={work.id}>
              <label className="flex min-h-11 items-center gap-3">
                <input type="checkbox" checked={!skipped.includes(work.id)} onChange={(e) => setSkipped(e.target.checked ? skipped.filter((id) => id !== work.id) : [...skipped, work.id])} />
                <span className="min-w-0 break-words"><bdi className="font-mono">{work.number}</bdi> <bdi>{work.title}</bdi>{work.date && <span className="text-muted-foreground"> <bdi>{work.date}</bdi></span>}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {link.error ? <p role="alert" className="text-destructive">{errMsg(link.error)}</p> : null}
      <Button className="min-h-11" disabled={!record || !chosen.length || link.isPending} onClick={() => link.mutate()} data-testid="button-link-makers">{say("Link as maker: {count}", { count: chosen.length })}</Button>
      {creating && <RecordForm start={{ kind: "person", label: entry.text.slice(0, 200) }} onClose={() => setCreating(false)} onSaved={(saved) => { setRecord(saved); setCreating(false); }} />}
    </div>
  );
}

export function ArtistReview() {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState("");
  const query = useQuery({ queryKey: ["authorities", "review", offset], queryFn: () => reviewTexts(offset) });
  if (query.isLoading) return <SkeletonRows rows={5} />;
  if (query.isError || !query.data) return <ErrorState onRetry={() => void query.refetch()} />;
  const { items, total } = query.data;
  return (
    <Panel title={say("Artist names without a record: {count}", { count: total })}>
      <div className="space-y-3 p-5 text-sm">
        <p className="text-muted-foreground">{say("The artist text on each object stays as written. Linking adds a maker record beside it.")}</p>
        <ul className="divide-y divide-border">
          {items.map((entry) => (
            <li key={entry.text} className="py-2">
              <button type="button" className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 text-start" aria-expanded={open === entry.text} onClick={() => setOpen(open === entry.text ? "" : entry.text)}>
                <bdi className="min-w-0 break-words font-medium">{entry.text}</bdi>
                <span className="text-muted-foreground">{say("Objects: {count}", { count: entry.works })}</span>
              </button>
              {open === entry.text && <Match entry={entry} />}
            </li>
          ))}
        </ul>
        {total > 20 && (
          <div className="flex gap-2">
            <Button variant="outline" className="min-h-11" disabled={!offset} onClick={() => setOffset(offset - 20)}>{say("Previous")}</Button>
            <Button variant="outline" className="min-h-11" disabled={offset + 20 >= total} onClick={() => setOffset(offset + 20)}>{say("Next")}</Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
