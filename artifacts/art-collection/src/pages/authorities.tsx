import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { Page, PageHeader, Panel, SkeletonRows, ErrorState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { useAppRuntime } from "@/lib/settings-context";
import { AUTHORITY_KINDS } from "../../../../lib/authority-roles.mjs";
import { kindLabel, listAuthorities, nameOf } from "@/features/authorities/api";
import { LookupSwitch } from "@/features/authorities/getty";
import { AuthorityDetailView } from "@/features/authorities/detail";
import { RecordForm } from "@/features/authorities/record-form";
import { ArtistReview } from "@/features/authorities/review";

const PAGE = 20;

function Records() {
  const [kind, setKind] = useState("");
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [offset, setOffset] = useState(0);
  const query = useQuery({ queryKey: ["authorities", "list", kind, search, archived, offset], queryFn: () => listAuthorities({ kind, search: search.trim(), archived, offset, limit: PAGE }) });
  const total = query.data?.total ?? 0;
  return (
    <Panel title={say("Records: {count}", { count: total })}>
      <div className="space-y-3 p-5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <select className="inp min-h-11 w-auto" value={kind} aria-label={say("Kind of record")} onChange={(e) => { setKind(e.target.value); setOffset(0); }} data-testid="select-authority-kind">
            <option value="">{say("All kinds")}</option>
            {AUTHORITY_KINDS.map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}
          </select>
          <input className="inp min-h-11 min-w-[12rem] flex-1" value={search} aria-label={say("Search by name")} placeholder={say("Search by name")} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} data-testid="input-authority-filter" />
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={archived} onChange={(e) => { setArchived(e.target.checked); setOffset(0); }} />{say("Show archived")}</label>
        </div>
        {query.isLoading ? <SkeletonRows rows={4} /> : query.isError ? <ErrorState onRetry={() => void query.refetch()} /> : (
          <ul className="divide-y divide-border">
            {query.data!.items.map((record) => (
              <li key={record.id}>
                <Link href={`/authorities/${record.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2" data-testid={`row-authority-${record.id}`}>
                  <bdi className="min-w-0 break-words font-medium">{nameOf(record)}</bdi>
                  <span className="text-muted-foreground">{kindLabel(record.kind)}{record.archived ? ` · ${say("Archived")}` : ""}</span>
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

export default function Authorities() {
  const { id } = useParams<{ id?: string }>();
  const [, go] = useLocation();
  const can = useAppRuntime().operator?.permissions.canMutateCatalogue;
  const [tab, setTab] = useState<"records" | "review">("records");
  const [creating, setCreating] = useState(false);
  // Opened after the form has closed, so the unsaved-work question is not asked about saved work.
  const [made, setMade] = useState(0);
  useEffect(() => {
    if (!made) return;
    setMade(0);
    go(`/authorities/${made}`);
  }, [made, go]);
  return (
    <Page>
      <PageHeader eyebrow={say("Names and terms")} title={say("People, places and terms")} desc={say("Record each name once, with its other spellings, and link it to objects.")}
        actions={id ? <Link href="/authorities" className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm">{say("All records")}</Link>
          : can ? <Button className="min-h-11" onClick={() => setCreating(true)} data-testid="button-new-authority">{say("New record")}</Button> : undefined} />
      {id ? <AuthorityDetailView key={id} id={Number(id)} /> : (
        <div className="space-y-4">
          {can && (
            <div className="flex flex-wrap gap-2">
              <Button variant={tab === "records" ? "default" : "outline"} className="min-h-11" aria-pressed={tab === "records"} onClick={() => setTab("records")}>{say("Records")}</Button>
              <Button variant={tab === "review" ? "default" : "outline"} className="min-h-11" aria-pressed={tab === "review"} onClick={() => setTab("review")} data-testid="button-tab-review">{say("Match artist names")}</Button>
            </div>
          )}
          {tab === "review" && can ? <ArtistReview /> : <Records />}
          <LookupSwitch />
        </div>
      )}
      {creating && <RecordForm onClose={() => setCreating(false)} onSaved={(saved) => { setCreating(false); setMade(saved.id); }} />}
    </Page>
  );
}
