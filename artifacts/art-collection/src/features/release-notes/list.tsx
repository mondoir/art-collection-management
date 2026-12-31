import { say } from "@/lib/i18n/phrase";
import { fmtDate } from "@/lib/format";
import { SECTIONS, type ReleaseNote, type ReleaseSection } from "../../../../../lib/release-notes.mjs";

// Read when drawn, so the headings follow the language. The notes themselves are
// written in English.
const headings = (): Record<ReleaseSection, string> => ({
  features: say("New features"), improvements: say("Improvements"), fixes: say("Bug fixes"),
  security: say("Security updates"), breaking: say("Breaking changes"), actions: say("What administrators need to do"),
});

const Lines = ({ items }: { items: string[] }) => (
  <ul lang="en" dir="ltr" className="list-disc space-y-1 ps-5 text-start">
    {items.map((item) => <li key={item}>{item}</li>)}
  </ul>
);

/** Each release with its highlights, and the full notes behind a control. */
export function ReleaseList({ releases }: { releases: ReleaseNote[] }) {
  const names = headings();
  return (
    <div className="space-y-4">
      {releases.map((release) => (
        <article key={release.version} className="space-y-2" data-testid={`release-${release.version}`}>
          <h3 className="font-semibold text-foreground"><bdi dir="ltr">{release.version}</bdi> <span className="font-normal text-muted-foreground">{fmtDate(release.date)}</span></h3>
          <Lines items={release.highlights} />
          {/* Anything an administrator must do is never hidden. */}
          {(["breaking", "actions"] as const).map((key) => release[key].length > 0 && (
            <div key={key} className="rounded border border-amber-500/40 bg-amber-500/10 p-3 space-y-1">
              <p className="font-medium text-foreground">{names[key]}</p>
              <Lines items={release[key]} />
            </div>
          ))}
          <details data-testid={`release-full-${release.version}`}>
            <summary className="flex min-h-11 cursor-pointer items-center text-primary underline underline-offset-4">{say("Full release notes")}</summary>
            <div className="space-y-3 pt-1">
              {SECTIONS.filter(([key]) => key !== "breaking" && key !== "actions" && release[key].length).map(([key]) => (
                <div key={key} className="space-y-1">
                  <p className="font-medium text-foreground">{names[key]}</p>
                  <Lines items={release[key]} />
                </div>
              ))}
            </div>
          </details>
        </article>
      ))}
    </div>
  );
}
