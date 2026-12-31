import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { ErrorState, Page, PageHeader, Panel, SkeletonRows } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { useAppRuntime } from "@/lib/settings-context";
import { listExhibitions, stateLabel, venueLine } from "@/features/exhibitions/api";
import { ExhibitionDetail } from "@/features/exhibitions/detail";
import { ExhibitionForm } from "@/features/exhibitions/forms";

const PAGE = 20;

function List() {
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [offset, setOffset] = useState(0);
  const query = useQuery({ queryKey: ["exhibitions", "list", search, archived, offset], queryFn: () => listExhibitions(search.trim(), archived, offset) });
  const total = query.data?.total ?? 0;
  return (
    <Panel title={say("Records: {count}", { count: total })}>
      <div className="space-y-3 p-5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <input className="inp min-h-11 min-w-[12rem] flex-1" value={search} aria-label={say("Search by title or organiser")} placeholder={say("Search by title or organiser")} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} />
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={archived} onChange={(e) => { setArchived(e.target.checked); setOffset(0); }} />{say("Show archived")}</label>
        </div>
        {query.isLoading ? <SkeletonRows rows={4} /> : query.isError ? <ErrorState onRetry={() => void query.refetch()} error={query.error} /> : (
          <ul className="divide-y divide-border">
            {query.data!.items.map((show) => (
              <li key={show.id}>
                <Link href={`/exhibitions/${show.id}`} className="block min-h-11 py-2" data-testid={`row-exhibition-${show.id}`}>
                  <span className="flex flex-wrap justify-between gap-2">
                    <bdi className="min-w-0 break-words font-medium">{show.title}</bdi>
                    <span className="text-muted-foreground">{stateLabel(show.state)}{show.archived ? ` · ${say("Archived")}` : ""}</span>
                  </span>
                  {show.venues.map((venue) => <span key={venue.id} className="block text-muted-foreground"><bdi>{venueLine(venue)}</bdi></span>)}
                </Link>
              </li>
            ))}
            {!total && <li className="py-2 text-muted-foreground">{say("No matching records")}</li>}
          </ul>
        )}
        {total > PAGE && (
          <div className="flex gap-2">
            <Button variant="outline" className="min-h-11" disabled={!offset} onClick={() => setOffset(offset - PAGE)}>{say("Previous")}</Button>
            <Button variant="outline" className="min-h-11" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>{say("Next")}</Button>
          </div>
        )}
      </div>
    </Panel>
  );
}

export default function Exhibitions() {
  const { id } = useParams<{ id?: string }>();
  const [, go] = useLocation();
  const can = useAppRuntime().operator?.permissions.canMutateCatalogue;
  const [creating, setCreating] = useState(false);
  // Opened after the form has closed, so the unsaved-work question is not asked about saved work.
  const [made, setMade] = useState(0);
  useEffect(() => {
    if (!made) return;
    setMade(0);
    go(`/exhibitions/${made}`);
  }, [made, go]);
  return (
    <Page>
      <PageHeader eyebrow={say("Exhibitions")} title={say("Exhibitions")} desc={say("Plan venues and dates, list the objects, and tie their loans, movements and condition checks.")}
        actions={id ? <Link href="/exhibitions" className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm">{say("All exhibitions")}</Link>
          : can ? <Button className="min-h-11" onClick={() => setCreating(true)} data-testid="button-new-exhibition">{say("New exhibition")}</Button> : undefined} />
      {id ? <ExhibitionDetail key={id} id={Number(id)} /> : <List />}
      {creating && <ExhibitionForm onClose={() => setCreating(false)} onSaved={(saved) => { setCreating(false); setMade(saved.id); }} />}
    </Page>
  );
}
