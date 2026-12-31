import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Field, Panel } from "@/components/kit";
import { FormDialog, useFS } from "@/components/record-forms/shared";
import { Button } from "@/components/ui/button";
import { apiJson } from "@/components/system-ops/types";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { RIGHTS_URIS } from "../../../../../lib/rights-statements.mjs";

type Description = {
  rightsUri: string | null; alternativeTitles: string[]; editionState: string | null;
  heightCm: string | null; widthCm: string | null; depthCm: string | null; updatedAt: string | null;
};

const rightsName = (uri: string) => RIGHTS_URIS.find((entry) => entry.uri === uri)?.name ?? uri;

function DescriptionForm({ url, record, onClose }: { url: string; record: Description; onClose: () => void }) {
  const { f, bind } = useFS({
    rightsUri: record.rightsUri ?? "", alternativeTitles: record.alternativeTitles.join("\n"), editionState: record.editionState ?? "",
    heightCm: record.heightCm ?? "", widthCm: record.widthCm ?? "", depthCm: record.depthCm ?? "",
  });
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () => apiJson(url, { method: "PUT", body: JSON.stringify({ ...f, alternativeTitles: (f.alternativeTitles ?? "").split("\n"), expectedUpdatedAt: record.updatedAt }) }),
    onSuccess: async () => {
      // A new rights statement ends a publication permission, which other screens show.
      await client.invalidateQueries();
      onClose();
    },
  });
  return (
    <FormDialog open onOpenChange={(open) => !open && onClose()} eyebrow={say("Cataloguing")} title={say("Standard description")}
      onSubmit={() => save.mutate()} pending={save.isPending} submitLabel={say("Save")} error={save.error}>
      <Field label={say("Other titles, one per line")}><textarea {...bind("alternativeTitles")} rows={3} /></Field>
      <Field label={say("Edition or state")} help={say("Such as 3/25, artist's proof or second state.")}><input {...bind("editionState")} maxLength={200} /></Field>
      <Field label={say("Height (cm)")}><input {...bind("heightCm")} inputMode="decimal" dir="ltr" /></Field>
      <Field label={say("Width (cm)")}><input {...bind("widthCm")} inputMode="decimal" dir="ltr" /></Field>
      <Field label={say("Depth (cm)")}><input {...bind("depthCm")} inputMode="decimal" dir="ltr" /></Field>
      <Field label={say("Rights statement")} help={say("Changing this ends any permission to publish the object until it is reviewed again.")}>
        <select {...bind("rightsUri")} data-testid="select-rights-uri">
          <option value="">{say("Not recorded")}</option>
          {RIGHTS_URIS.map((entry) => <option key={entry.uri} value={entry.uri}>{entry.name}</option>)}
        </select>
      </Field>
    </FormDialog>
  );
}

/** Fields that museum standards and exports ask for. */
export function StandardDescription({ artworkId }: { artworkId: number }) {
  const can = useAppRuntime().operator?.permissions.canMutateCatalogue;
  const [editing, setEditing] = useState(false);
  const url = `/artworks/${artworkId}/description`;
  const query = useQuery({ queryKey: ["description", artworkId], queryFn: () => apiJson<Description>(url) });
  const d = query.data;
  const rows: [string, string | null | undefined, boolean?][] = d ? [
    [say("Other titles, one per line"), d.alternativeTitles.join("\n")], [say("Edition or state"), d.editionState],
    [say("Height (cm)"), d.heightCm], [say("Width (cm)"), d.widthCm], [say("Depth (cm)"), d.depthCm],
  ] : [];
  const filled = rows.filter(([, value]) => value);
  return (
    <Panel title={say("Standard description")}>
      <div className="space-y-3 p-5 text-sm">
        {d && !filled.length && !d.rightsUri && <p className="text-muted-foreground">{say("Nothing recorded yet.")}</p>}
        <dl className="space-y-2">
          {filled.map(([key, value]) => <div key={key}><dt className="eyebrow">{key}</dt><dd className="whitespace-pre-line break-words"><bdi>{value}</bdi></dd></div>)}
          {d?.rightsUri && <div><dt className="eyebrow">{say("Rights statement")}</dt><dd><a className="break-words underline" href={d.rightsUri} target="_blank" rel="noreferrer"><bdi>{rightsName(d.rightsUri)}</bdi></a></dd></div>}
        </dl>
        {can && d && <Button variant="outline" className="min-h-11" onClick={() => setEditing(true)} data-testid="button-edit-description">{say("Edit description")}</Button>}
        {query.error ? <p role="alert" className="text-destructive">{errMsg(query.error)}</p> : null}
      </div>
      {editing && d && <DescriptionForm url={url} record={d} onClose={() => setEditing(false)} />}
    </Panel>
  );
}
