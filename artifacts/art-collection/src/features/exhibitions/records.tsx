import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { errMsg, fmtDate } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { addRecord, kindLabel, recordChoices, removeRecord, type Kind, type ObjectEntry } from "./api";

/** The loans, movements and condition checks tied to one object on the list. */
export function EntryRecords({ exhibitionId, entry, can }: { exhibitionId: number; entry: ObjectEntry; can: boolean }) {
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState("");
  const { tEnum } = useAppRuntime();
  const client = useQueryClient();
  const changed = () => client.invalidateQueries({ queryKey: ["exhibitions"] });
  const choices = useQuery({ queryKey: ["exhibitions", "choices", exhibitionId, entry.id], queryFn: () => recordChoices(exhibitionId, entry.id), enabled: adding });
  const add = useMutation({
    mutationFn: () => {
      const [kind, refId] = picked.split(":");
      return addRecord(exhibitionId, entry.id, kind as Kind, Number(refId));
    },
    onSuccess: async () => { setPicked(""); setAdding(false); await changed(); },
  });
  const remove = useMutation({ mutationFn: (recordId: number) => removeRecord(exhibitionId, entry.id, recordId), onSuccess: changed });
  const describe = (choice: { date: string; label: string; status: string }) => [fmtDate(choice.date), choice.label, choice.status && tEnum(choice.status)].filter(Boolean).join(" · ");
  const tied = new Set(entry.records.map((record) => `${record.kind}:${record.refId}`));
  const open = (["loan", "movement", "condition"] as const).flatMap((kind) => (choices.data?.[kind] ?? []).filter((c) => !tied.has(`${kind}:${c.refId}`)).map((c) => ({ kind, ...c })));
  const failed = choices.error ?? add.error ?? remove.error;
  return (
    <div className="mt-2 space-y-2">
      {entry.records.length > 0 && (
        <ul className="space-y-1">
          {entry.records.map((record) => (
            <li key={record.id} className="flex flex-wrap items-center justify-between gap-2" data-testid={`row-record-${record.id}`}>
              <span className="min-w-0 break-words text-muted-foreground"><span className="eyebrow me-2">{kindLabel(record.kind)}</span><bdi>{describe(record)}</bdi></span>
              {can && <Button variant="outline" size="sm" className="min-h-11" disabled={remove.isPending} onClick={() => remove.mutate(record.id)}>{say("Remove link")}</Button>}
            </li>
          ))}
        </ul>
      )}
      {can && !adding && <Button variant="outline" size="sm" className="h-auto min-h-11 max-w-full whitespace-normal py-2" onClick={() => setAdding(true)} data-testid={`button-tie-${entry.id}`}>{say("Link a loan, movement or condition check")}</Button>}
      {adding && (
        <div className="flex flex-wrap items-center gap-2">
          <select className="inp min-h-11 min-w-0 flex-1" value={picked} aria-label={say("Record to link")} onChange={(e) => setPicked(e.target.value)} data-testid="select-record">
            <option value="">{choices.isLoading ? say("Loading...") : open.length ? say("Choose a record") : say("No records to link")}</option>
            {open.map((c) => <option key={`${c.kind}:${c.refId}`} value={`${c.kind}:${c.refId}`}>{`${kindLabel(c.kind)}: ${describe(c)}`}</option>)}
          </select>
          <Button className="min-h-11" disabled={!picked || add.isPending} onClick={() => add.mutate()} data-testid="button-add-record">{say("Add link")}</Button>
          <Button variant="outline" className="min-h-11" onClick={() => { setAdding(false); setPicked(""); }}>{say("Cancel")}</Button>
          <Link href={`/catalogue/${entry.artworkId}`} className="inline-flex min-h-11 items-center underline">{say("Open the object to record a new one")}</Link>
        </div>
      )}
      {failed ? <p role="alert" className="text-destructive">{errMsg(failed)}</p> : null}
    </div>
  );
}
