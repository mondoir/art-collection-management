// Records whose arrival could not be told. A registrar assigns each one once.
import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiJson } from "@/components/system-ops/types";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/format";
import { say } from "@/lib/i18n/phrase";
import { useAppRuntime } from "@/lib/settings-context";

import { useKeepInRange } from "@/features/paging/keep-in-range";
const PAGE = 10;
type Item = { kind: "movement" | "condition"; id: number; artworkId: number; title: string; date: string; note: string; receipts: { id: number; reference: string; date: string }[] };

function Row({ item, onDone }: { item: Item; onDone: () => void }) {
  const { toast } = useToast();
  const [receipt, setReceipt] = useState("");
  const [busy, setBusy] = useState(false);
  const label = `${item.kind === "movement" ? say("Placement") : say("Condition report")}, ${item.date}, ${item.title}`;
  const save = async () => {
    setBusy(true);
    try {
      await apiJson("/intake/evidence-review", { method: "POST", body: JSON.stringify({ kind: item.kind, id: item.id, receiptId: receipt === "none" ? null : Number(receipt) }) });
      onDone();
    } catch (error) {
      toast({ title: say("The record was not assigned"), description: errMsg(error), variant: "destructive" });
      setBusy(false);
    }
  };
  return (
    <li className="space-y-2 py-3">
      <p className="font-medium">{label}</p>
      <p className="text-xs text-muted-foreground">{item.note}</p>
      <div className="flex flex-wrap items-center gap-2">
        <select className="inp max-w-sm" aria-label={`${say("Entry receipt")}: ${label}`} value={receipt} onChange={(e) => setReceipt(e.target.value)}>
          <option value="">{say("Choose the arrival")}</option>
          {item.receipts.map((r) => <option key={r.id} value={r.id}>{r.reference} ({r.date})</option>)}
          <option value="none">{say("Not part of any arrival")}</option>
        </select>
        <Button type="button" variant="outline" className="min-h-11" disabled={!receipt || busy} onClick={() => void save()}>{say("Save")}</Button>
      </div>
    </li>
  );
}

export function EvidenceReview() {
  const { t } = useAppRuntime();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ["intake-evidence-review", page],
    queryFn: () => apiJson<{ total: number; items: Item[] }>(`/intake/evidence-review?page=${page}`),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  useKeepInRange(page, list.data && !list.isPlaceholderData ? Math.ceil(list.data.total / PAGE) : null, setPage);
  if (!list.data?.total) return null;
  const pages = Math.ceil(list.data.total / PAGE);
  const done = () => {
    void client.invalidateQueries({ queryKey: ["intake-evidence-review"] });
    void client.invalidateQueries({ queryKey: ["intake-open"] });
  };
  return (
    <section className="space-y-1" data-testid="section-evidence-review">
      <p className="font-medium">{say("Records to assign to an arrival")} ({list.data.total})</p>
      <p className="text-muted-foreground">{say("These could belong to more than one arrival, so none was chosen for them.")}</p>
      <ul className="divide-y divide-border">{list.data.items.map((item) => <Row key={`${item.kind}-${item.id}`} item={item} onDone={done} />)}</ul>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" className="min-h-11" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("previousPage")}</Button>
          <span dir="ltr">{page} / {pages}</span>
          <Button type="button" variant="outline" className="min-h-11" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t("nextPage")}</Button>
        </div>
      )}
    </section>
  );
}
