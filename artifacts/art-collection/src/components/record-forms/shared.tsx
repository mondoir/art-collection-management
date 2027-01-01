import { locationLabel } from "@/lib/location-label";
import { say } from "@/lib/i18n/phrase";
import { useLeaveGuard } from "@/lib/use-leave-guard";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useAppRuntime } from "@/lib/settings-context";
import { Loader2 } from "lucide-react";
import { useListLocations } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { SearchableSelect } from "@/components/searchable-select";
import { useRefresh } from "@/lib/use-refresh";
import { errMsg } from "@/lib/format";

/** The server records whoever is signed in, so the name is shown and not asked for. */
export function useAuthoriser() {
  const name = useAppRuntime().operator?.user.fullName ?? "";
  return { name, note: <p className="text-sm text-muted-foreground sm:col-span-2" data-testid="text-authoriser">{say("Recorded as authorised by {name}.", { name })}</p> };
}

export type S = Record<string, string>;
export function useFS(init: S) {
  const [f, setF] = useState<S>(init);
  const bind = (k: string) => ({
    value: f[k] ?? "",
    onChange: (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value })),
    "data-testid": `input-${k}`,
    className: "inp",
  });
  return { f, setF, bind };
}

export function FormDialog({ open, onOpenChange, eyebrow, title, desc, onSubmit, pending, submitLabel, children, wide, error }: {
  open: boolean; onOpenChange: (o: boolean) => void; eyebrow: string; title: string; desc?: string; onSubmit: () => void; pending: boolean; submitLabel: string; children: ReactNode; wide?: boolean; error?: unknown;
}) {
  const { t } = useAppRuntime();
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (!open) setChanged(false);
  }, [open]);
  useLeaveGuard(open && (changed || pending), t("formDiscard"));
  // Leaving must not lose what was typed, or abandon a request that is under way.
  const leave = (next: boolean) => {
    if (next) return onOpenChange(true);
    if (pending || (changed && !window.confirm(t("formDiscard")))) return;
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={leave}>
      <DialogContent className={`max-h-[92dvh] overflow-y-auto border-card-border bg-card ${wide ? "sm:max-w-3xl" : "sm:max-w-xl"}`}>
        <DialogHeader>
          <div className="eyebrow">{eyebrow}</div>
          <DialogTitle className="font-display text-2xl font-light">{title}</DialogTitle>
          {desc && <DialogDescription>{desc}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (!pending) onSubmit(); }} onInput={() => setChanged(true)} className="space-y-4">
          {children}
          {error ? <p role="alert" className="rounded border border-destructive/40 p-3 text-sm text-destructive">{errMsg(error)}</p> : null}
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="ghost" onClick={() => leave(false)} data-testid="button-cancel">{t("cancel")}</Button>
            <Button type="submit" disabled={pending} data-testid="button-submit">{pending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}{submitLabel}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LocationSelect({
  value,
  onChange,
  blank,
  id,
  "aria-describedby": ariaDescribedBy,
  internalOnly,
}: {
  internalOnly?: boolean;
  value: string;
  onChange: (v: string) => void;
  blank: string;
  id?: string;
  "aria-describedby"?: string;
}) {
  const { data } = useListLocations();
  const options = useMemo(
    () =>
      (data ?? []).filter((l) => !internalOnly || l.locationType !== "external_loan").map((l) => ({
        value: String(l.id),
        label: locationLabel(l),
        sublabel: [l.building, l.floor && say("Floor {floor}", { floor: l.floor }), l.room].filter(Boolean).join(", "),
        searchText: `${l.code} ${l.name} ${l.building ?? ""} ${l.room ?? ""}`,
      })),
    [data, internalOnly],
  );
  return (
    <SearchableSelect
      id={id}
      aria-describedby={ariaDescribedBy}
      options={options}
      value={value}
      onChange={onChange}
      allowNone
      noneLabel={blank}
      placeholder={blank}
      searchPlaceholder={say("Search location code, vault, or gallery...")}
      testId="select-location"
    />
  );
}

export function useDone(onOpenChange: (o: boolean) => void, msg: string) {
  const { toast } = useToast();
  const refresh = useRefresh();
  return {
    onSuccess: () => { refresh(); toast({ title: msg, description: say("Entry written to the local audit trail.") }); onOpenChange(false); },
    onError: (e: unknown) => toast({ title: say("Could not save"), description: errMsg(e), variant: "destructive" }),
  };
}

export type DP = { open: boolean; onOpenChange: (o: boolean) => void };
