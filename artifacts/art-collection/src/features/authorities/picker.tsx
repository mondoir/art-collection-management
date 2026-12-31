import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { kindLabel, listAuthorities, nameOf, type Authority } from "./api";

/** Finds a record by any of its names. The person picks; nothing is picked for them. */
export function AuthorityPicker({ label, kinds, value, onChange, exclude }: {
  label: string; kinds: readonly string[]; value: Authority | null; onChange: (record: Authority | null) => void; exclude?: number;
}) {
  const [text, setText] = useState("");
  const kind = kinds.join();
  const search = text.trim();
  const found = useQuery({
    queryKey: ["authorities", "pick", kinds.join(), search],
    queryFn: () => listAuthorities({ kind, search, limit: 9 }),
    enabled: !value,
  });
  const matches = (found.data?.items ?? []).filter((r) => r.id !== exclude).slice(0, 8);
  if (value)
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="break-words font-medium" data-testid="text-picked">{nameOf(value)}</span>
        <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => onChange(null)}>{say("Change")}</Button>
      </div>
    );
  return (
    <div className="space-y-2">
      {/* Enter searches as you type; it must not submit a surrounding form. */}
      <input className="inp min-h-11 w-full" value={text} aria-label={label} placeholder={say("Search by name")} autoComplete="off"
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} data-testid="input-authority-search" />
      <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded border border-border">
        {matches.map((record) => (
          <li key={record.id}>
            <button type="button" className="min-h-11 w-full break-words px-3 py-2 text-start text-sm hover:bg-muted" onClick={() => onChange(record)} data-testid={`option-authority-${record.id}`}>
              {nameOf(record)} <span className="text-xs text-muted-foreground">{kindLabel(record.kind)}</span>
            </button>
          </li>
        ))}
        {!matches.length && <li className="px-3 py-2 text-sm text-muted-foreground">{found.isLoading ? say("Loading...") : say("No matching records")}</li>}
      </ul>
    </div>
  );
}
