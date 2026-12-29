import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import {
  useListPermanentRegister,
  type RegisterEntry,
} from "@workspace/api-client-react";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const labels = {
  get current() { return say("Current"); },
  get missing() { return say("Missing from catalogue"); },
  get conflict() { return say("Catalogue differs"); },
  get historical() { return say("Previous revision"); },
};
const PAGE = 20;
function Revision({ entry }: { entry: RegisterEntry }) {
  const review = entry.state === "missing" || entry.state === "conflict";
  return (
    <li className="border-t py-4 break-words">
      <div className="flex flex-wrap justify-between gap-2">
        <strong>
          {entry.accessionNumber || entry.objectNumber} · {entry.title}
        </strong>
        <span
          className={
            review ? "text-destructive font-medium" : "text-muted-foreground"
          }
        >
          {labels[entry.state]}
        </span>
      </div>
      <p>
        {entry.artistMaker} ·{" "}
        {entry.deaccessioned
          ? say("Deaccessioned")
          : entry.legalStatus.replaceAll("_", " ")}
      </p>
      <p className="text-muted-foreground">{say("Revision {revision} · {event} ·", { revision: entry.revision, event: entry.event })}{" "}
        {new Date(entry.createdAt).toLocaleString()}
      </p>
      {entry.previousNumber && <p>{say("Previous number: {previousNumber}", { previousNumber: entry.previousNumber })}</p>}
      {entry.otherNumbers && <p>{say("Number history: {otherNumbers}", { otherNumbers: entry.otherNumbers })}</p>}
      <details>
        <summary className="cursor-pointer py-3 focus-visible:ring-2">{say("Record details")}</summary>
        <p>{say("Object number: {objectNumber}", { objectNumber: entry.objectNumber })}</p>
        <p className="break-all font-mono text-xs">{entry.registerId}</p>
        {entry.annotation && (
          <p className="whitespace-pre-wrap">{entry.annotation}</p>
        )}
      </details>
    </li>
  );
}
export function PermanentRegister() {
  const [number, setNumber] = useState("");
  const [filter, setFilter] = useState("");
  const [conflicts, setConflicts] = useState(false);
  const [before, setBefore] = useState<string>();
  const query = useListPermanentRegister(
    {
      number: filter || undefined,
      before,
      conflicts: conflicts ? "true" : undefined,
    },
    { query: { retry: false, gcTime: 0 } },
  );
  const entries = query.data ?? [];
  return (
    <Panel
      title={say("Permanent register")}
      eyebrow={say("Collection history")}
      actions={
        <Button
          className="min-h-11"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >{say("Refresh")}</Button>
      }
    >
      <div className="space-y-3 p-5 text-sm">
        <p>{say("This history survives catalogue restores. Before changing a missing or conflicting record, compare the latest revision with a verified backup. Do not assign its number to another work.")}</p>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setBefore(undefined);
            setFilter(number.trim());
          }}
        >
          <label className="min-w-0 flex-1">{say("Current or previous number")}<Input
              className="min-h-11 mt-1"
              value={number}
              maxLength={200}
              onChange={(event) => setNumber(event.target.value)}
            />
          </label>
          <Button className="min-h-11">{say("Search")}</Button>
          <label className="inline-flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={conflicts}
              onChange={(event) => {
                setConflicts(event.target.checked);
                setBefore(undefined);
              }}
            />{say("Needs reconciliation")}</label>
        </form>
        <div role="status">
          {query.isError
            ? say("Could not load the register. Refresh to retry.")
            : query.isFetching
              ? say("Loading register…")
              : !entries.length
                ? say("No matching entries on this page.")
                : null}
        </div>
        {!query.isError && (
          <ol>
            {entries.map((entry) => (
              <Revision key={entry.id} entry={entry} />
            ))}
          </ol>
        )}
        {before && (
          <Button
            className="min-h-11"
            variant="outline"
            onClick={() => setBefore(undefined)}
          >{say("First page")}</Button>
        )}
        {entries.length === PAGE && (
          <Button
            className="min-h-11"
            variant="outline"
            onClick={() => setBefore(String(entries.at(-1)!.id))}
          >{say("Older entries")}</Button>
        )}
      </div>
    </Panel>
  );
}
