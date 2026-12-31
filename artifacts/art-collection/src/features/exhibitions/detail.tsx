import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorState, Panel, SkeletonRows } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { getExhibition, removeVenue, stateLabel, updateExhibition, venueLine, type Exhibition, type Venue } from "./api";
import { ExhibitionForm, VenueForm } from "./forms";
import { ObjectList } from "./objects";

export function ExhibitionDetail({ id }: { id: number }) {
  const can = !!useAppRuntime().operator?.permissions.canMutateCatalogue;
  const [editing, setEditing] = useState(false);
  const [venue, setVenue] = useState<Venue | "new" | null>(null);
  const [leaving, setLeaving] = useState<number | null>(null);
  const client = useQueryClient();
  const changed = () => client.invalidateQueries({ queryKey: ["exhibitions"] });
  const query = useQuery({ queryKey: ["exhibitions", "one", id], queryFn: () => getExhibition(id) });
  const archive = useMutation({ mutationFn: (record: Exhibition) => updateExhibition(id, { archived: !record.archived, expectedUpdatedAt: record.updatedAt }), onSuccess: changed });
  const remove = useMutation({ mutationFn: (venueId: number) => removeVenue(id, venueId), onSuccess: async () => { setLeaving(null); await changed(); } });
  if (query.isLoading) return <SkeletonRows rows={5} />;
  if (query.isError || !query.data) return <ErrorState onRetry={() => void query.refetch()} error={query.error} />;
  const record = query.data;
  const open = can && !record.archived;
  const failed = archive.error ?? remove.error;
  return (
    <div className="space-y-6">
      <Panel title={record.title}>
        <div className="space-y-3 p-5 text-sm">
          <p data-testid="text-state">{stateLabel(record.state)}{record.archived ? ` · ${say("Archived")}` : ""}</p>
          {record.organiser && <div><div className="eyebrow">{say("Organiser")}</div><bdi>{record.organiser}</bdi></div>}
          {record.summary && <p className="whitespace-pre-line break-words">{record.summary}</p>}
          {can && (
            <div className="flex flex-wrap gap-2">
              {!record.archived && <Button variant="outline" className="min-h-11" onClick={() => setEditing(true)}>{say("Edit exhibition")}</Button>}
              <Button variant="outline" className="min-h-11" disabled={archive.isPending} onClick={() => archive.mutate(record)}>{record.archived ? say("Restore record") : say("Archive")}</Button>
            </div>
          )}
          {failed ? <p role="alert" className="text-destructive">{errMsg(failed)}</p> : null}
        </div>
      </Panel>
      <Panel title={say("Venues and dates")}>
        <div className="space-y-3 p-5 text-sm">
          <ul className="divide-y divide-border">
            {record.venues.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <bdi className="min-w-0 break-words">{venueLine(v)}</bdi>
                {open && (
                  <span className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" className="min-h-11" onClick={() => setVenue(v)}>{say("Edit venue")}</Button>
                    <Button variant={leaving === v.id ? "destructive" : "outline"} size="sm" className="min-h-11" disabled={remove.isPending}
                      onClick={() => (leaving === v.id ? remove.mutate(v.id) : setLeaving(v.id))}>{leaving === v.id ? say("Confirm removal") : say("Remove venue")}</Button>
                  </span>
                )}
              </li>
            ))}
            {!record.venues.length && <li className="text-muted-foreground">{say("No venues yet.")}</li>}
          </ul>
          {open && <Button className="min-h-11" onClick={() => setVenue("new")} data-testid="button-add-venue">{say("Add venue")}</Button>}
        </div>
      </Panel>
      <ObjectList exhibitionId={id} can={open} />
      {editing && <ExhibitionForm record={record} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      {venue && <VenueForm exhibitionId={id} venue={venue === "new" ? undefined : venue} onClose={() => setVenue(null)} />}
    </div>
  );
}
