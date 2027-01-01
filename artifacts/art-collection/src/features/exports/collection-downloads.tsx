import { say } from "@/lib/i18n/phrase";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmThenDownload } from "@/features/confirm-password/ensure";
// Read when drawn, so it follows the language.
const options = () => [
  ["metadata", say("Metadata only (JSON)")],
  ["portable", say("Portable archive with files (JSON)")],
  ["evidence", say("Audit and rights evidence (JSON)")],
] as const;
export function CollectionDownloads({ api }: { api: string }) {
  return (
    <div className="flex max-w-full flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {options().map(([mode, label]) => (
          <Button asChild key={mode} variant="outline" className="min-h-11">
            <a
              href={`${api}/system/export?mode=${mode}`}
              data-testid={`export-${mode}`}
              onClick={confirmThenDownload}
            >
              <Download aria-hidden="true" className="size-4" />
              {label}
            </a>
          </Button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{say("Confidential downloads. None of these files is a restore backup. The evidence file holds every audit event, rights decision, register entry and sealed receipt.")}</p>
    </div>
  );
}
