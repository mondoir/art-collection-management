import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { ErrorState, Panel, SkeletonRows } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { getAuthority, kindLabel, mergeAuthority, nameOf, roleLabel, updateAuthority, type Authority } from "./api";
import { AuthorityPicker } from "./picker";
import { RecordForm } from "./record-form";

export function AuthorityDetailView({ id }: { id: number }) {
  const can = useAppRuntime().operator?.permissions.canMutateCatalogue;
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [into, setInto] = useState<Authority | null>(null);
  const [offset, setOffset] = useState(0);
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["authorities", "one", id, offset], queryFn: () => getAuthority(id, offset), placeholderData: (before) => (before?.id === id ? before : undefined) });
  const done = async () => {
    setMerging(false);
    setInto(null);
    await client.invalidateQueries({ queryKey: ["authorities"] });
  };
  const archive = useMutation({ mutationFn: (record: Authority) => updateAuthority(id, { archived: !record.archived, expectedUpdatedAt: record.updatedAt }), onSuccess: done });
  const merge = useMutation({ mutationFn: (record: Authority) => mergeAuthority(record, into!.id), onSuccess: done });
  if (query.isLoading) return <SkeletonRows rows={5} />;
  if (query.isError || !query.data) return <ErrorState onRetry={() => void query.refetch()} error={query.error} />;
  const record = query.data;
  const rows: [string, string | null | undefined][] = [
    [say("Kind of record"), kindLabel(record.kind)], [say("Detail that tells it apart"), record.detail],
    [say("Other names, one per line"), record.otherNames.join("\n")], [say("Broader record"), record.broader && nameOf(record.broader)], [say("Note"), record.note],
  ];
  const failed = archive.error ?? merge.error;
  return (
    <div className="space-y-6">
      <Panel title={nameOf(record)}>
        <div className="space-y-3 p-5 text-sm">
          {record.mergedIntoId && <p><Link className="underline" href={`/authorities/${record.mergedIntoId}`}>{say("Merged into another record. Open it.")}</Link></p>}
          {record.archived && !record.mergedIntoId && <p>{say("Archived")}</p>}
          <dl className="space-y-2">
            {rows.filter(([, value]) => value).map(([key, value]) => <div key={key}><dt className="eyebrow">{key}</dt><dd className="whitespace-pre-line break-words">{value}</dd></div>)}
            {record.externalUri && <div><dt className="eyebrow">{say("Reference link")}</dt><dd><a className="break-all underline" dir="ltr" href={record.externalUri} target="_blank" rel="noreferrer">{record.externalUri}</a></dd></div>}
          </dl>
          {can && !record.mergedIntoId && (
            <div className="flex flex-wrap gap-2">
              {!record.archived && <Button variant="outline" className="min-h-11" onClick={() => setEditing(true)} data-testid="button-edit-authority">{say("Edit record")}</Button>}
              {!record.archived && <Button variant="outline" className="min-h-11" onClick={() => setMerging(!merging)} data-testid="button-merge">{say("Merge a duplicate")}</Button>}
              <Button variant="outline" className="min-h-11" disabled={archive.isPending} onClick={() => archive.mutate(record)}>{record.archived ? say("Restore record") : say("Archive")}</Button>
            </div>
          )}
          {merging && (
            <div className="space-y-2 rounded border border-border p-3">
              <p>{say("Merge this record into the one you choose. Its links and names move there. Check that both mean the same.")}</p>
              <AuthorityPicker label={say("Record to keep")} kinds={[record.kind]} exclude={record.id} value={into} onChange={setInto} />
              <Button className="min-h-11" disabled={!into || merge.isPending} onClick={() => merge.mutate(record)} data-testid="button-merge-confirm">{say("Merge")}</Button>
            </div>
          )}
          {failed ? <p role="alert" className="text-destructive">{errMsg(failed)}</p> : null}
        </div>
      </Panel>
      <Panel title={say("Linked objects")}>
        <ul className="divide-y divide-border p-5 text-sm">
          {record.works.map((work) => (
            <li key={`${work.id}-${work.role}`} className="flex flex-wrap justify-between gap-2 py-2">
              <Link href={`/catalogue/${work.id}`} className="min-h-11 min-w-0 break-words underline"><bdi className="font-mono">{work.number}</bdi> <bdi>{work.title}</bdi></Link>
              <span className="text-muted-foreground">{roleLabel(work.role)}</span>
            </li>
          ))}
          {!record.works.length && <li className="text-muted-foreground">{say("No objects are linked yet.")}</li>}
        </ul>
        {record.worksTotal > 100 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-5 text-sm">
            <Button variant="outline" className="min-h-11" disabled={!offset} onClick={() => setOffset(offset - 100)}>{say("Previous")}</Button>
            <bdi>{offset + 1}–{Math.min(offset + 100, record.worksTotal)} / {record.worksTotal}</bdi>
            <Button variant="outline" className="min-h-11" disabled={offset + 100 >= record.worksTotal} onClick={() => setOffset(offset + 100)}>{say("Next")}</Button>
          </div>
        )}
      </Panel>
      {editing && <RecordForm record={record} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
    </div>
  );
}
