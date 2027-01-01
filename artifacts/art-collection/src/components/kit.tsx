import { say } from "@/lib/i18n/phrase";
import { Children, cloneElement, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, HelpCircle, Inbox, MoveHorizontal, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { errMsg, tone } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// The first page keeps the browser's own focus; later ones are announced.
let pageShown = false;

export function PageHeader({ eyebrow, title, desc, actions }: { eyebrow: string; title: string; desc?: string; actions?: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (pageShown) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
    pageShown = true;
  }, []);
  useEffect(() => { document.title = `${title} · Mondoir Collection Manager`; }, [title]);
  return (
    <header className="mb-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-[1_1_16rem]">
          <div className="eyebrow mb-2">{eyebrow}</div>
          <h1 ref={heading} tabIndex={-1} className="outline-none font-display text-3xl md:text-[2.6rem] leading-[1.05] font-light tracking-tight break-words">{title}</h1>
          {desc && <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{desc}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className="ledger-rule mt-6" />
    </header>
  );
}

const toneCls = {
  ok: "bg-[hsl(168_32%_34%/.12)] text-[hsl(168_40%_24%)] border-[hsl(168_32%_34%/.3)]",
  warn: "bg-[hsl(32_68%_46%/.12)] text-[hsl(30_70%_30%)] border-[hsl(32_68%_46%/.3)]",
  bad: "bg-[hsl(355_58%_36%/.1)] text-[hsl(355_58%_32%)] border-[hsl(355_58%_36%/.3)]",
  info: "bg-[hsl(224_48%_24%/.08)] text-[hsl(224_48%_26%)] border-[hsl(224_48%_24%/.25)]",
  neutral: "bg-muted text-muted-foreground border-border",
};
export function Pill({ value, label, className }: { value: string; label?: string; className?: string }) {
  const { tEnum, isRtl } = useAppRuntime();
  return (
    <span
      data-testid={`status-${value}`}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-[11px]",
        isRtl ? "font-sans font-medium" : "font-mono text-[10.5px] uppercase tracking-wider",
        toneCls[tone(value)],
        className,
      )}
    >
      <span className="h-1 w-1 rounded-full bg-current" />
      {label ?? tEnum(value)}
    </span>
  );
}

export function Panel({ title, eyebrow, children, className, actions }: { title?: string; eyebrow?: string; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={cn("rounded-md border border-card-border bg-card shadow-[0_1px_0_hsl(36_20%_80%),0_12px_30px_-22px_hsl(224_48%_20%/.35)]", className)}>
      {(title || eyebrow) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-card-border px-5 py-3.5">
          <div className="min-w-0 flex-1">
            {eyebrow && <div className="eyebrow">{eyebrow}</div>}
            {title && <h2 className="font-display text-lg break-words">{title}</h2>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

type ControlProps = { id?: string; "aria-describedby"?: string; children?: ReactNode };

/**
 * Names the control itself. A plain wrapper (an input beside its icon or button)
 * is looked into, so the label never points at the box around the control.
 */
function labelControl(children: ReactNode, autoId: string, hintId?: string) {
  let controlId = autoId;
  let done = false;
  const visit = (node: ReactNode): ReactNode => {
    if (done || !isValidElement(node)) return node;
    const element = node as ReactElement<ControlProps>;
    if (element.type === "div" || element.type === "span") {
      return cloneElement(element, undefined, ...Children.toArray(element.props.children).map(visit));
    }
    // Other native elements, such as an icon beside the input, are not controls.
    if (typeof element.type === "string" && !["input", "select", "textarea", "button"].includes(element.type)) return node;
    done = true;
    controlId = element.props.id ?? autoId;
    const describedBy = [element.props["aria-describedby"], hintId].filter(Boolean).join(" ");
    return cloneElement(element, { id: controlId, ...(describedBy ? { "aria-describedby": describedBy } : {}) });
  };
  return { element: visit(children), controlId };
}

export function Field({ label, children, className, hint, help }: { label: string; children: ReactNode; className?: string; hint?: string; help?: string }) {
  const [helpOpen, setHelpOpen] = useState(false);
  const autoId = useId();
  const hintId = hint ? `${autoId}-hint` : undefined;
  const { element: enhancedChild, controlId } = labelControl(children, autoId, hintId);
  return (
    <div className={cn("block", className)}>
      <div className="mb-1.5 flex items-center gap-1.5">
        <label htmlFor={controlId} className="eyebrow cursor-pointer">{label}</label>
        {help && (
          <Tooltip open={helpOpen} onOpenChange={setHelpOpen}>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-help-trigger="true"
                aria-label={say("Help for {label}", { label: label })}
                aria-expanded={helpOpen}
                onMouseEnter={() => setHelpOpen(true)}
                onMouseLeave={() => setHelpOpen(false)}
                onBlur={() => setHelpOpen(false)}
                onClick={(e) => {
                  e.preventDefault();
                  setHelpOpen((v) => !v);
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <HelpCircle className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-xs border border-border bg-card px-3 py-2 text-xs font-normal normal-case leading-relaxed tracking-normal text-foreground shadow-md">
              {help}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      {enhancedChild}
      {hint && <span id={hintId} className="mt-1 block text-[11px] text-muted-foreground">{hint}</span>}
    </div>
  );
}

export function Options({ list, current, blank }: { list: string[]; current?: string; blank?: string }) {
  const { tEnum } = useAppRuntime();
  const all = current && !list.includes(current) ? [current, ...list] : list;
  return (
    <>
      {blank !== undefined && <option value="">{blank}</option>}
      {all.map((v) => <option key={v} value={v}>{tEnum(v)}</option>)}
    </>
  );
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="divide-y divide-border">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-4">
          <Skeleton className="h-3 w-20 bg-muted" />
          <Skeleton className="h-3 flex-1 bg-muted" style={{ maxWidth: `${50 + ((i * 17) % 40)}%` }} />
          <Skeleton className="h-3 w-16 bg-muted" />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({ onRetry, message, error }: { onRetry: () => void; message?: string; error?: unknown }) {
  const { t } = useAppRuntime();
  // A refusal or a missing record is an answer. Only its absence is a connection problem.
  const status = (error as { status?: number } | null | undefined)?.status;
  const answered = status !== undefined && status < 500;
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <AlertTriangle className="h-6 w-6 text-destructive" />
      <p className="font-display text-lg">{answered ? errMsg(error) : t("serverNoResponse")}</p>
      {(message || !answered) && <p className="text-sm text-muted-foreground">{message ?? t("serverCheckHint")}</p>}
      <button data-testid="button-retry" onClick={onRetry} className="mt-2 inline-flex items-center gap-2 rounded border border-border px-3 py-1.5 text-sm hover:bg-muted"><RotateCcw className="h-3.5 w-3.5" /> {t("retry")}</button>
    </div>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-full border border-dashed border-accent/50 text-accent">
        {icon ?? <Inbox className="h-6 w-6 opacity-75" />}
      </div>
      <p className="font-display text-xl">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ResponsiveTable({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [hasOverflow, setHasOverflow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      setHasOverflow(el.scrollWidth - el.clientWidth > 6);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    window.addEventListener("resize", check);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", check);
    };
  }, [children]);

  return (
    <div className={cn("relative", className)}>
      {hasOverflow && (
        <div className="flex items-center justify-end gap-1.5 border-b border-border/60 bg-muted/30 px-4 py-1.5 text-[11px] text-muted-foreground">
          <MoveHorizontal className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span>{say("Scroll horizontally to view all columns")}</span>
        </div>
      )}
      <div
        ref={ref}
        role="region"
        aria-label={say("Scrollable data table")}
        tabIndex={hasOverflow ? 0 : undefined}
        className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      >
        {children}
      </div>
    </div>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} className="mx-auto w-full max-w-[1400px] px-5 py-8 md:px-10 md:py-10">
      {children}
    </motion.div>
  );
}

export function Seg<T extends string>({ value, onChange, options, testid }: { value: T; onChange(v: T): void; options: { value: T; label: string }[]; testid: string }) {
  return (
    <div className="inline-flex max-w-full flex-wrap rounded border border-border bg-card p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} data-testid={`${testid}-${o.value || "all"}`} onClick={() => onChange(o.value)}
          className={cn("relative rounded-sm px-3 py-1 text-xs transition-colors", value === o.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return <th className={cn("eyebrow whitespace-nowrap px-4 py-2.5 text-start font-normal", className)}>{children}</th>;
}
export function Td({ children, className, dir }: { children?: ReactNode; className?: string; dir?: "ltr" | "rtl" }) {
  return <td dir={dir} className={cn("px-4 py-3 align-top text-sm", className)}>{children}</td>;
}
