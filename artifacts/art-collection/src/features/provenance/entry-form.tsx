import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Field } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { getAuthority, type Authority } from "@/features/authorities/api";
import { AuthorityPicker } from "@/features/authorities/picker";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { PROVENANCE_CERTAINTY, PROVENANCE_METHODS } from "../../../../../lib/provenance.mjs";
import { certaintyLabel, methodLabel, saveEntry, type ProvenanceEntry } from "./api";

const blank = (entry: ProvenanceEntry | null) => ({
  ownerName: entry?.ownerName ?? "", method: entry?.method ?? "", certainty: entry?.certainty ?? "", dateFrom: entry?.dateFrom ?? "",
  dateTo: entry?.dateTo ?? "", place: entry?.place ?? "", source: entry?.source ?? "", note: entry?.note ?? "", isPublic: entry?.isPublic ?? false,
});

/** A new entry, or a correction to one. Nothing is filled in from other text. */
export function ProvenanceForm({ artworkId, entry, onSaved, onCancel }: {
  artworkId: number; entry: ProvenanceEntry | null; onSaved: () => Promise<unknown>; onCancel: () => void;
}) {
  const [f, setF] = useState(() => blank(entry));
  const [authorityId, setAuthorityId] = useState(entry?.authorityId ?? null);
  const [record, setRecord] = useState<Authority | null>(null);
  const bind = (key: "ownerName" | "method" | "certainty" | "dateFrom" | "dateTo" | "place" | "source" | "note") => ({
    className: "inp min-h-11 w-full", value: f[key],
    onChange: (e: { target: { value: string } }) => setF((p) => ({ ...p, [key]: e.target.value })),
  });
  const save = useMutation({ mutationFn: () => saveEntry(artworkId, { ...f, authorityId }, entry), onSuccess: onSaved });
  const pick = (next: Authority | null) => {
    setRecord(next);
    setAuthorityId(next?.id ?? null);
    if (next) setF((p) => ({ ...p, ownerName: next.label }));
  };
  const linked = useMutation({ mutationFn: () => getAuthority(authorityId!), onSuccess: setRecord });
  return (
    <form className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} data-testid="form-provenance">
      <Field label={say("Owner")} hint={f.method === "unknown" ? say("Leave empty for a period nobody can account for.") : undefined}>
        <input {...bind("ownerName")} maxLength={300} data-testid="input-provenance-owner" />
      </Field>
      <div className="space-y-1">
        <div className="eyebrow">{say("Linked person or organisation")}</div>
        {authorityId && !record
          ? <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => linked.mutate()}>{say("Show")}</Button>
              <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => pick(null)}>{say("Remove link")}</Button>
            </div>
          : <AuthorityPicker label={say("Search by name")} kinds={["person", "organisation"]} value={record} onChange={pick} />}
      </div>
      <Field label={say("How it passed to this owner")}>
        <select {...bind("method")} data-testid="select-provenance-method" required><option value="">{say("Choose")}</option>{PROVENANCE_METHODS.map((m) => <option key={m} value={m}>{methodLabel(m)}</option>)}</select>
      </Field>
      <Field label={say("How certain")}>
        <select {...bind("certainty")} data-testid="select-provenance-certainty" required><option value="">{say("Choose")}</option>{PROVENANCE_CERTAINTY.map((c) => <option key={c} value={c}>{certaintyLabel(c)}</option>)}</select>
      </Field>
      <Field label={say("From")} hint={say("A year, a year and month, or a full date.")}><input {...bind("dateFrom")} dir="ltr" placeholder="1931" maxLength={10} /></Field>
      <Field label={say("To")}><input {...bind("dateTo")} dir="ltr" placeholder="1954-06" maxLength={10} /></Field>
      <Field label={say("Place")}><input {...bind("place")} maxLength={300} /></Field>
      <Field label={say("Source of this information")}><input {...bind("source")} maxLength={2000} data-testid="input-provenance-source" /></Field>
      <Field label={say("Note")} className="sm:col-span-2"><input {...bind("note")} maxLength={2000} /></Field>
      <label className="flex min-h-11 items-center gap-2 sm:col-span-2">
        <input type="checkbox" checked={f.isPublic} onChange={(e) => setF((p) => ({ ...p, isPublic: e.target.checked }))} data-testid="check-provenance-public" />
        <span>{say("Include in standard exports of published works. The note is never included.")}</span>
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" className="min-h-11" disabled={save.isPending} data-testid="button-save-provenance">{say("Save entry")}</Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={onCancel}>{say("Cancel")}</Button>
      </div>
      {save.error || linked.error ? <p role="alert" className="text-destructive sm:col-span-2">{errMsg(save.error ?? linked.error)}</p> : null}
    </form>
  );
}
