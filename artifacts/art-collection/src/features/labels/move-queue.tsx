import { locationLabel } from "@/lib/location-label";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useListLocations } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Field, Panel } from "@/components/kit";
import { apiJson } from "@/components/system-ops/types";
import { say } from "@/lib/i18n/phrase";
import { errMsg, today } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { resolveScan } from "./api";
import { Scanner } from "./scanner";

type Item = { id: number; number: string; title: string; state: "waiting" | "moved" | "failed"; problem?: string };

/** Scan several objects, then record one movement for each to the chosen place. */
export function MoveQueue() {
  const { operator } = useAppRuntime();
  const { data: locations = [] } = useListLocations();
  const client = useQueryClient();
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [authorizedBy, setAuthorizedBy] = useState(operator?.user.fullName ?? "");
  const [items, setItems] = useState<Item[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const waiting = items.filter((item) => item.state !== "moved");
  // A loan has its own procedure, so a borrower's site is never a destination here.
  const places = locations.filter((l) => l.locationType !== "external_loan");

  const add = async (code: string) => {
    try {
      const { matches } = await resolveScan(code);
      const object = matches.find((m) => m.type === "object");
      const place = matches.find((m) => m.type === "location");
      if (object) {
        setItems((list) => (list.some((i) => i.id === object.id && i.state !== "moved") ? list : [...list.filter((i) => i.id !== object.id), { ...object, state: "waiting" }]));
        setMessage(say("Added {number}", { number: object.number }));
      } else if (place) {
        setTo(String(place.id));
        setMessage(say("Destination: {name}", { name: place.title }));
      } else setMessage(say("Nothing matches {code}", { code }));
    } catch (error) {
      setMessage(errMsg(error));
    }
  };
  const record = async () => {
    setBusy(true);
    for (const item of waiting) {
      let next: Item;
      try {
        await apiJson("/movements", { method: "POST", body: JSON.stringify({ artworkId: item.id, toLocationId: Number(to), movedAt: today(), reason: reason.trim(), authorizedBy: authorizedBy.trim() }) });
        next = { ...item, state: "moved", problem: undefined };
      } catch (error) {
        next = { ...item, state: "failed", problem: errMsg(error) };
      }
      setItems((list) => list.map((i) => (i.id === item.id ? next : i)));
    }
    await client.invalidateQueries();
    setBusy(false);
  };

  return (
    <Panel title={say("Move scanned objects")}>
      <div className="space-y-3 p-5">
        <Scanner onCode={(code) => void add(code)} />
        <p role="status" className="text-sm text-muted-foreground" data-testid="text-move-message">{message}</p>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label={say("Destination")}>
            <select className="inp" value={to} onChange={(e) => setTo(e.target.value)} data-testid="select-move-to">
              <option value="">{say("Choose a location...")}</option>
              {places.map((l) => <option key={l.id} value={l.id}>{locationLabel(l)}</option>)}
            </select>
          </Field>
          <Field label={say("Reason for the move")}><input className="inp" value={reason} onChange={(e) => setReason(e.target.value)} data-testid="input-move-reason" /></Field>
          <Field label={say("Authorised by")}><input className="inp" value={authorizedBy} onChange={(e) => setAuthorizedBy(e.target.value)} data-testid="input-move-authority" /></Field>
        </div>
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" data-testid={`row-move-${item.id}`}>
              <span className="min-w-0"><bdi className="font-mono text-xs">{item.number}</bdi> {item.title}</span>
              <span className="flex items-center gap-2">
                {item.state === "moved" && <span role="status">{say("Moved")}</span>}
                {item.problem && <span role="alert" className="text-destructive">{item.problem}</span>}
                {item.state !== "moved" && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setItems((list) => list.filter((i) => i.id !== item.id))}>{say("Remove")}</Button>}
              </span>
            </li>
          ))}
        </ul>
        <Button className="min-h-11" disabled={busy || !to || !waiting.length || reason.trim().length < 2 || authorizedBy.trim().length < 2} onClick={() => void record()} data-testid="button-record-moves">
          {say("Record {count} movements", { count: waiting.length })}
        </Button>
      </div>
    </Panel>
  );
}
