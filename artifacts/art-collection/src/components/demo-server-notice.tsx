import { FileSpreadsheet, ServerOff } from "lucide-react";
import type { ReactNode } from "react";
import { useAppRuntime } from "@/lib/settings-context";
import { DEMO_PASSWORD, DEMO_STRINGS } from "./demo-strings";

const IS_DEMO = import.meta.env.VITE_DEMO_MODE === "true";

/**
 * Marks controls that need a real server. In an installation the children are
 * returned unchanged; in the demonstration they are shown, explained and inactive.
 */
export function ServerOnly({ children }: { children: ReactNode }) {
  const { lang } = useAppRuntime();
  if (!IS_DEMO) return <>{children}</>;
  return (
    <div className="space-y-3">
      <p role="note" data-testid="note-server-only" className="flex items-start gap-2 border border-primary/30 bg-primary/10 px-4 py-3 text-sm">
        <ServerOff className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        {DEMO_STRINGS[lang].serverOnly}
      </p>
      <fieldset disabled className="min-w-0 [&_button]:cursor-not-allowed">{children}</fieldset>
    </div>
  );
}

/** Tells demonstration visitors what to type where an installation asks for their password. */
export function DemoPasswordHint() {
  const { lang } = useAppRuntime();
  if (!IS_DEMO) return null;
  return (
    <span className="mt-1 block text-xs font-normal normal-case tracking-normal text-muted-foreground" data-testid="note-demo-password">
      {DEMO_STRINGS[lang].password} <code dir="ltr" className="select-all font-mono text-foreground">{DEMO_PASSWORD}</code>
    </span>
  );
}

/** Why two things here work only on an installation. */
export function DemoStandardsNote() {
  const { lang } = useAppRuntime();
  if (!IS_DEMO) return null;
  return <p role="note" data-testid="note-demo-standards" className="border border-primary/30 bg-primary/10 px-4 py-3">{DEMO_STRINGS[lang].standards}</p>;
}

/** Fictional spreadsheets for trying the import wizard in the demonstration. */
export function DemoSamples() {
  const { lang } = useAppRuntime();
  if (!IS_DEMO) return null;
  const words = DEMO_STRINGS[lang];
  const link = "inline-flex min-h-11 items-center gap-2 border border-border bg-card px-3 text-sm underline-offset-4 hover:underline";
  return (
    <div className="flex flex-wrap items-center gap-3 border border-primary/30 bg-primary/10 px-4 py-3 text-sm" data-testid="note-demo-samples">
      <p className="min-w-0 flex-1 basis-60">{words.samples}</p>
      <a className={link} href={`${import.meta.env.BASE_URL}samples/sample-works.csv`} download>
        <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> {words.sampleValid}
      </a>
      <a className={link} href={`${import.meta.env.BASE_URL}samples/sample-works-with-errors.csv`} download>
        <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> {words.sampleErrors}
      </a>
    </div>
  );
}
