import { useCallback, useState } from "react";
import { Link, useLocation } from "wouter";
import { Page, PageHeader, Panel } from "@/components/kit";
import { resolveScan, type ScanMatch } from "@/features/labels/api";
import { Scanner } from "@/features/labels/scanner";
import { MoveQueue } from "@/features/labels/move-queue";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

const pageOf = (match: ScanMatch) => (match.type === "object" ? `/catalogue/${match.id}` : `/catalogue?location=${match.id}`);

/** Finds a record from the number on its label. */
export default function Scan() {
  const { operator } = useAppRuntime();
  const [, go] = useLocation();
  const [choices, setChoices] = useState<ScanMatch[]>([]);
  const [message, setMessage] = useState("");

  const open = useCallback(async (code: string) => {
    setMessage("");
    setChoices([]);
    try {
      const { matches } = await resolveScan(code);
      if (matches.length === 1) go(pageOf(matches[0]!));
      else if (matches.length) setChoices(matches);
      else setMessage(say("Nothing matches this code. The record may have been removed."));
    } catch (error) {
      setMessage(errMsg(error));
    }
  }, [go]);

  return (
    <Page>
      <PageHeader eyebrow={say("Labels and scanning")} title={say("Scan")} desc={say("Open a record from its label, or move several objects at once.")}
        actions={<Link href="/labels" className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm" data-testid="link-print-labels">{say("Print labels")}</Link>} />
      <div className="space-y-6">
        <Panel title={say("Find a record")}>
          <div className="space-y-3 p-5">
            <Scanner autoFocus onCode={(code) => void open(code)} />
            {message && <p role="alert" className="text-sm text-destructive" data-testid="text-scan-message">{message}</p>}
            {choices.length > 0 && (
              <ul className="divide-y divide-border">
                {choices.map((m) => (
                  <li key={`${m.type}-${m.id}`}><Link href={pageOf(m)} className="flex min-h-11 items-center gap-2 text-sm hover:underline"><bdi className="font-mono text-xs">{m.number}</bdi> {m.title}</Link></li>
                ))}
              </ul>
            )}
          </div>
        </Panel>
        {operator?.permissions.canMutateCatalogue && <MoveQueue />}
      </div>
    </Page>
  );
}
