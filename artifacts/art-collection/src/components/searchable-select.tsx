import { say } from "@/lib/i18n/phrase";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, X, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SearchableOption {
  value: string;
  label: string;
  sublabel?: string;
  searchText?: string;
}

export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = say("Select..."),
  searchPlaceholder = say("Search by number, title, or name..."),
  allowNone = false,
  noneLabel = say("None"),
  disabled = false,
  testId,
  id,
  "aria-describedby": ariaDescribedBy,
}: {
  options: SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  allowNone?: boolean;
  noneLabel?: string;
  disabled?: boolean;
  testId?: string;
  id?: string;
  "aria-describedby"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const closePopup = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      setTimeout(() => triggerRef.current?.focus(), 0);
    }
  };

  const togglePopup = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        setOpenUp(spaceBelow < 280 && spaceAbove > spaceBelow);
      }
      return next;
    });
  };

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 60);
    return options
      .filter((o) => {
        const hay = `${o.label} ${o.sublabel ?? ""} ${o.searchText ?? ""}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 60);
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closePopup(true);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    // Attach on window in capture phase so Escape fires strictly before Radix Dialog's document-level listener
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setQuery("");
    }
  }, [open]);

  return (
    <div ref={containerRef} className="relative" data-testid={testId}>
      <div className="relative flex items-center">
        <button
          ref={triggerRef}
          id={id}
          type="button"
          disabled={disabled}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-describedby={ariaDescribedBy}
          onClick={togglePopup}
          className={cn(
            "inp flex items-center justify-between gap-2 text-start",
            selected && allowNone && !disabled && "pe-12",
            !selected && "text-muted-foreground",
          )}
        >
          <span className="min-w-0 flex-1 truncate">
            {selected ? selected.label : placeholder}
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </button>
        {selected && allowNone && !disabled && (
          <button
            type="button"
            onClick={() => {
              onChange("");
              triggerRef.current?.focus();
            }}
            className="absolute end-8 inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            aria-label={say("Clear selection")}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="dialog"
          aria-label={searchPlaceholder}
          className={cn(
            "absolute z-50 w-full rounded-md border border-card-border bg-card shadow-lg",
            openUp ? "bottom-full mb-1" : "top-full mt-1",
          )}
        >
          <div className="flex items-center gap-2 border-b border-border px-2.5 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              aria-label={searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button type="button" aria-label={say("Clear search filter")} onClick={() => setQuery("")} className="text-muted-foreground hover:text-foreground">
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <ul role="listbox" className="max-h-60 overflow-y-auto py-1 text-xs">
            {allowNone && (
              <li role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={!value}
                  onClick={() => {
                    onChange("");
                    closePopup(true);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between px-3 py-2 text-start hover:bg-accent/10",
                    !value && "bg-accent/10 font-medium text-foreground",
                  )}
                >
                  <span className="text-muted-foreground">{noneLabel}</span>
                  {!value && <Check className="h-3.5 w-3.5 text-accent" />}
                </button>
              </li>
            )}
            {filtered.length === 0 ? (
              <li className="px-3 py-4 text-center text-muted-foreground">{say("No matching records")}</li>
            ) : (
              filtered.map((o) => {
                const isSelected = o.value === value;
                return (
                  <li key={o.value} role="presentation">
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onChange(o.value);
                        closePopup(true);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 px-3 py-2 text-start hover:bg-accent/10",
                        isSelected && "bg-accent/10 font-medium",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-foreground">{o.label}</div>
                        {o.sublabel && (
                          <div className="truncate text-[11px] text-muted-foreground">{o.sublabel}</div>
                        )}
                      </div>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-accent" />}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
          {options.length > 60 && (
            <div className="border-t border-border px-3 py-1.5 text-[10.5px] text-muted-foreground">{say("Showing top matches of {length} records. Type to narrow results.", { length: options.length })}</div>
          )}
        </div>
      )}
    </div>
  );
}
