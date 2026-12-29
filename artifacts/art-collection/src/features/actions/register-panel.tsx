import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { EmptyState, ErrorState, Panel, Pill, SkeletonRows } from "@/components/kit";
import { Button } from "@/components/ui/button";

type List = { isLoading: boolean; isError: boolean; totalItems: number; refetch: () => unknown };

export function RegisterPanel(props: {
  title: string;
  eyebrow: string;
  list: List;
  icon: ReactNode;
  empty: [string, string];
  newLabel: string;
  onNew?: () => void;
  extra?: ReactNode;
  children: ReactNode;
}) {
  const add = props.onNew && (
    <Button size="sm" className="min-h-11" onClick={props.onNew} data-testid="button-register-new">
      <Plus className="me-1.5 h-3.5 w-3.5" /> {props.newLabel}
    </Button>
  );
  return (
    <Panel title={props.title} eyebrow={props.eyebrow} actions={add || undefined}>
      <div className="space-y-4 p-5">
        {props.extra}
        {props.list.isLoading ? (
          <SkeletonRows rows={4} />
        ) : props.list.isError ? (
          <ErrorState onRetry={() => props.list.refetch()} />
        ) : !props.list.totalItems ? (
          <EmptyState icon={props.icon} title={props.empty[0]} body={props.empty[1]} />
        ) : (
          <ul className="divide-y divide-border text-sm">{props.children}</ul>
        )}
      </div>
    </Panel>
  );
}

export function RegisterRow(props: { meta: ReactNode; title: ReactNode; detail?: ReactNode; status: string; statusLabel?: string; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <div className="font-mono text-xs text-muted-foreground">{props.meta}</div>
        <div className="break-words font-medium">{props.title}</div>
        {props.detail && <div className="whitespace-pre-line break-words text-xs text-muted-foreground">{props.detail}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Pill value={props.status} label={props.statusLabel} />
        {props.children}
      </div>
    </li>
  );
}
