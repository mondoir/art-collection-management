import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "wouter";
import { Printer } from "lucide-react";
import { Page, PageHeader, Panel, Field, SkeletonRows, ErrorState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { locationLabels, objectLabels } from "@/features/labels/api";
import { LABEL_FORMATS } from "@/features/labels/formats";
import { Label, type LabelContent } from "@/features/labels/label";
import { ObjectPicker } from "@/features/labels/picker";
import { PrintSheet } from "@/features/labels/sheet";
import { say } from "@/lib/i18n/phrase";

const LIMIT = 500;

export default function Labels() {
  const search = new URLSearchParams(useSearch());
  const [kind, setKind] = useState<"objects" | "locations">(search.has("locations") ? "locations" : "objects");
  const [chosen, setChosen] = useState<number[]>(() => (search.get("objects") ?? "").split(",").map(Number).filter((id) => Number.isInteger(id) && id > 0).slice(0, LIMIT));
  const [skipped, setSkipped] = useState<number[]>([]);
  const [formatId, setFormatId] = useState(LABEL_FORMATS[0]!.id);
  const format = LABEL_FORMATS.find((f) => f.id === formatId)!;
  const objects = useQuery({ queryKey: ["labels", "objects", chosen], queryFn: () => objectLabels(chosen), enabled: kind === "objects" && chosen.length > 0 });
  const places = useQuery({ queryKey: ["labels", "locations"], queryFn: locationLabels, enabled: kind === "locations" });
  const query = kind === "objects" ? objects : places;
  const items: LabelContent[] = kind === "objects"
    ? (chosen.length ? (objects.data ?? []) : []).map((o) => ({ key: `o${o.id}`, number: o.number, title: o.title, subtitle: o.artist }))
    : (places.data ?? []).filter((l) => !skipped.includes(l.id)).map((l) => ({ key: `l${l.id}`, number: l.number, title: l.title }));

  return (
    <Page>
      <PageHeader eyebrow={say("Labels and scanning")} title={say("Print labels")} desc={say("The QR code and barcode on a label hold its number only: no web address, no values and no personal details.")}
        actions={<Link href="/scan" className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm">{say("Scan")}</Link>} />
      <div className="space-y-6">
        <Panel>
          <div className="grid gap-3 p-5 md:grid-cols-3">
            <Field label={say("Label for")}>
              <select className="inp" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} data-testid="select-label-kind">
                <option value="objects">{say("Objects")}</option>
                <option value="locations">{say("Storage places")}</option>
              </select>
            </Field>
            <Field label={say("Label size")}>
              <select className="inp" value={formatId} onChange={(e) => setFormatId(e.target.value)} data-testid="select-label-format">
                {LABEL_FORMATS.map((f) => <option key={f.id} value={f.id}>{f.name()}</option>)}
              </select>
            </Field>
            <div className="flex items-end">
              <Button className="min-h-11" disabled={!items.length || query.isFetching} onClick={() => window.print()} data-testid="button-print-labels">
                <Printer className="me-1.5 h-4 w-4" />{say("Print labels: {count}", { count: items.length })}
              </Button>
            </div>
          </div>
          <p className="px-5 pb-5 text-xs text-muted-foreground">{say("In the print window, choose actual size (100%) and turn headers and footers off. Test one sheet on plain paper first.")}</p>
        </Panel>
        {kind === "objects" ? (
          <ObjectPicker chosen={chosen} limit={LIMIT} onChange={setChosen} />
        ) : (
          <Panel title={say("Storage places")}>
            <ul className="divide-y divide-border p-5">
              {places.data?.map((l) => (
                <li key={l.id}>
                  <label className="flex min-h-11 items-center gap-3 text-sm">
                    <input type="checkbox" checked={!skipped.includes(l.id)} onChange={(e) => setSkipped((list) => (e.target.checked ? list.filter((id) => id !== l.id) : [...list, l.id]))} />
                    <bdi className="font-mono text-xs">{l.number}</bdi> {l.title}
                  </label>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        <Panel title={say("Preview")}>
          <div className="p-5">
            {query.isLoading ? <SkeletonRows /> : query.isError ? <ErrorState onRetry={() => query.refetch()} /> : !items.length ? (
              <p className="text-sm text-muted-foreground" role="status">{say("Nothing is selected yet.")}</p>
            ) : (
              <div className="flex flex-wrap gap-3 overflow-x-auto" dir="ltr">
                {items.slice(0, 12).map((content) => <div key={content.key} className="border border-dashed border-border"><Label content={content} format={format} /></div>)}
              </div>
            )}
          </div>
        </Panel>
      </div>
      <PrintSheet items={items} format={format} />
    </Page>
  );
}
