import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Field } from "@/components/kit";
import { FormDialog, useFS } from "@/components/record-forms/shared";
import { useToast } from "@/hooks/use-toast";
import { say } from "@/lib/i18n/phrase";
import { AUTHORITY_KINDS, type AuthorityKind } from "../../../../../lib/authority-roles.mjs";
import { createAuthority, getAuthority, kindLabel, listAuthorities, nameOf, updateAuthority, type Authority } from "./api";
import { GettySearch } from "./getty";
import { AuthorityPicker } from "./picker";

/** Records a person, organisation, place or term, or corrects one. */
export function RecordForm({ record, start, onClose, onSaved }: {
  record?: Authority; start?: { kind: AuthorityKind; label: string }; onClose: () => void; onSaved: (record: Authority) => void;
}) {
  const { f, setF, bind } = useFS({
    kind: record?.kind ?? start?.kind ?? "person", label: record?.label ?? start?.label ?? "", detail: record?.detail ?? "",
    otherNames: record?.otherNames.join("\n") ?? "", externalUri: record?.externalUri ?? "", note: record?.note ?? "",
  });
  const kind = f.kind as AuthorityKind;
  const nests = kind === "place" || kind === "term";
  const [broader, setBroader] = useState<Authority | null>(null);
  const [cleared, setCleared] = useState(false);
  const current = useQuery({ queryKey: ["authorities", "one", record?.broaderId, 0], queryFn: () => getAuthority(record!.broaderId!), enabled: !!record?.broaderId });
  const chosen = broader ?? (cleared ? null : (current.data ?? null));
  const [separate, setSeparate] = useState(false);
  const { toast } = useToast();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () => {
      const body = {
        label: f.label, detail: f.detail, externalUri: f.externalUri, note: f.note,
        otherNames: (f.otherNames ?? "").split("\n").filter((name) => name.trim()),
        ...(separate ? { separate } : {}),
        ...(nests ? { broaderId: chosen?.id ?? (cleared ? null : (record?.broaderId ?? null)) } : {}),
      };
      return record ? updateAuthority(record.id, { ...body, expectedUpdatedAt: record.updatedAt }) : createAuthority({ ...body, kind });
    },
    onSuccess: async (saved) => {
      await client.invalidateQueries({ queryKey: ["authorities"] });
      toast({ title: say("Record saved") });
      onSaved(saved);
    },
  });
  const code = (save.error as { code?: string } | null)?.code;
  const namesakes = code === "AUTHORITY_CHOICE_REQUIRED" || code === "AUTHORITY_DETAIL_REQUIRED";
  const found = useQuery({ queryKey: ["authorities", "namesakes", kind, f.label], queryFn: () => listAuthorities({ kind, search: f.label, limit: 5 }), enabled: namesakes });
  return (
    <FormDialog open onOpenChange={(open) => !open && onClose()} eyebrow={say("Names and terms")} title={record ? say("Edit record") : say("New record")}
      onSubmit={() => save.mutate()} pending={save.isPending} submitLabel={say("Save")} error={save.error}>
      {!record && !start && (
        <Field label={say("Kind of record")}>
          <select {...bind("kind")}>{AUTHORITY_KINDS.map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}</select>
        </Field>
      )}
      <Field label={say("Preferred name")}><input {...bind("label")} required maxLength={200} /></Field>
      <Field label={say("Detail that tells it apart")} help={say("Such as life dates, nationality or region.")}><input {...bind("detail")} maxLength={200} /></Field>
      <Field label={say("Other names, one per line")}><textarea {...bind("otherNames")} rows={3} /></Field>
      {nests && (
        <Field label={say("Broader record")}>
          <AuthorityPicker label={say("Broader record")} kinds={[kind]} exclude={record?.id} value={chosen}
            onChange={(next) => { setBroader(next); setCleared(!next); }} />
        </Field>
      )}
      <Field label={say("Reference link")} help={say("For example a Getty or Wikidata address.")}><input {...bind("externalUri")} type="url" maxLength={500} dir="ltr" /></Field>
      {kind !== "series" && <GettySearch kind={kind} name={f.label ?? ""} onPick={(externalUri) => setF((p) => ({ ...p, externalUri }))} />}
      <Field label={say("Note")}><textarea {...bind("note")} rows={2} maxLength={2000} /></Field>
      {namesakes && (
        <div className="space-y-2 rounded border border-border p-3 text-sm">
          <ul>{found.data?.items.map((r) => <li key={r.id} className="break-words">{nameOf(r)}</li>)}</ul>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={separate} onChange={(e) => setSeparate(e.target.checked)} data-testid="checkbox-separate" />
            {say("This is a different one. Record it separately.")}
          </label>
        </div>
      )}
    </FormDialog>
  );
}
