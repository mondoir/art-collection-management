import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Field, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { ArtworkSelect } from "@/features/paging/artwork-select";
import { apiJson } from "@/components/system-ops/types";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

type Side = "part_of" | "has_part" | "pair" | "related";
type Relation = { id: number; relation: Side; note: string | null; other: { id: number; number: string; title: string; archived: boolean } };
const PAGE = 100;

/** How the other object stands to this one. */
const sideLabel = (side: Side) =>
  ({ part_of: say("Part of"), has_part: say("Has part"), pair: say("Pair with"), related: say("Related object") })[side];

/** The whole, parts, pair and related objects of one object. */
export function ArtworkRelations({ artworkId }: { artworkId: number }) {
  const can = useAppRuntime().operator?.permissions.canMutateCatalogue;
  const [side, setSide] = useState<Side>("has_part");
  const [other, setOther] = useState("");
  const [note, setNote] = useState("");
  const [offset, setOffset] = useState(0);
  const client = useQueryClient();
  const url = `/artworks/${artworkId}/relations`;
  const list = useQuery({ queryKey: ["relations", artworkId, offset], queryFn: () => apiJson<{ total: number; items: Relation[] }>(`${url}?offset=${offset}`) });
  // The other object's page shows the same link, so every list is refreshed.
  const changed = () => client.invalidateQueries({ queryKey: ["relations"] });
  const add = useMutation({
    mutationFn: () => apiJson(url, { method: "POST", body: JSON.stringify({ relation: side, otherId: Number(other), note }) }),
    onSuccess: async () => { setOther(""); setNote(""); await changed(); },
  });
  const remove = useMutation({ mutationFn: (id: number) => apiJson(`${url}/${id}`, { method: "DELETE" }), onSuccess: async () => { setOffset(0); await changed(); } });
  const failed = list.error ?? add.error ?? remove.error;
  return (
    <Panel title={say("Linked objects")}>
      <div className="space-y-3 p-5 text-sm">
        <ul className="divide-y divide-border">
          {list.data?.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid={`row-relation-${item.id}`}>
              <span className="min-w-0 break-words">
                <span className="eyebrow me-2">{sideLabel(item.relation)}</span>
                {item.other.archived
                  ? <span><bdi className="font-mono">{item.other.number}</bdi> <bdi>{item.other.title}</bdi> · {say("Archived")}</span>
                  : <Link href={`/catalogue/${item.other.id}`} className="underline"><bdi className="font-mono">{item.other.number}</bdi> <bdi>{item.other.title}</bdi></Link>}
                {item.note && <span className="block text-muted-foreground"><bdi>{item.note}</bdi></span>}
              </span>
              {can && <Button variant="outline" size="sm" className="min-h-11" disabled={remove.isPending} onClick={() => remove.mutate(item.id)}>{say("Remove link")}</Button>}
            </li>
          ))}
          {list.data && !list.data.total && <li className="text-muted-foreground">{say("Nothing is linked yet.")}</li>}
        </ul>
        {list.data && list.data.total > PAGE && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" className="min-h-11" disabled={!offset} onClick={() => setOffset(offset - PAGE)}>{say("Previous")}</Button>
            <bdi>{offset + 1}–{Math.min(offset + PAGE, list.data.total)} / {list.data.total}</bdi>
            <Button variant="outline" className="min-h-11" disabled={offset + PAGE >= list.data.total} onClick={() => setOffset(offset + PAGE)}>{say("Next")}</Button>
          </div>
        )}
        {can && (
          <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
            <Field label={say("How they belong together")}>
              <select className="inp min-h-11" value={side} onChange={(e) => setSide(e.target.value as Side)} data-testid="select-relation">
                {(["has_part", "part_of", "pair", "related"] as const).map((value) => <option key={value} value={value}>{sideLabel(value)}</option>)}
              </select>
            </Field>
            <Field label={say("Other object")}><ArtworkSelect value={other} onChange={setOther} /></Field>
            <Field label={say("Note")}><input className="inp min-h-11" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="self-end">
              <Button className="min-h-11" disabled={!other || add.isPending} onClick={() => add.mutate()} data-testid="button-add-relation">{say("Add link")}</Button>
            </div>
          </div>
        )}
        {failed ? <p role="alert" className="text-destructive">{errMsg(failed)}</p> : null}
      </div>
    </Panel>
  );
}
