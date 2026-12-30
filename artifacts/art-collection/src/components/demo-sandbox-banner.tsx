import { ArrowUpRight, ChevronDown, RotateCcw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useAppRuntime } from "@/lib/settings-context";
import { DEMO_STRINGS } from "./demo-strings";
import { repositoryUrl } from "../../../../lib/release-identity.mjs";

/** Provided by the demonstration runtime before the application starts. */
interface DemoControls {
  account: string;
  accounts: { email: string; fullName: string; role: string }[];
  switchAccount: (email: string) => Promise<void>;
  reset: () => void;
}
const controls = () => (window as unknown as { mondoirDemo?: DemoControls }).mondoirDemo;

export function DemoSandboxBanner() {
  const { lang, tEnum } = useAppRuntime();
  const words = DEMO_STRINGS[lang];
  const demo = controls();
  // Phones show the notice; the controls open on request so the application keeps the screen.
  const [open, setOpen] = useState(false);
  const link = "inline-flex min-h-11 items-center gap-1 underline underline-offset-4 hover:text-white sm:min-h-0";
  return (
    <div className="bg-[hsl(350_62%_16%)] text-[hsl(38_40%_92%)] px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-x-4 gap-y-2" data-testid="banner-demo">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-[hsl(40_58%_62%)] shrink-0" />
        <span className="min-w-0 flex-1">{words.notice}</span>
        <button type="button" className="flex min-h-11 min-w-11 items-center justify-center md:hidden" aria-expanded={open} aria-label={words.options} onClick={() => setOpen(!open)} data-testid="button-demo-options">
          <ChevronDown className={`h-4 w-4 ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      <div className={`${open ? "flex" : "hidden"} w-full flex-wrap items-center gap-x-4 gap-y-2 md:flex md:w-auto`}>
        {demo && (
          <label className="flex items-center gap-2">
            <span>{words.actingAs}</span>
            <select
              data-testid="select-demo-role"
              className="min-h-11 max-w-[60vw] border border-[hsl(38_40%_92%/0.4)] bg-[hsl(350_62%_16%)] px-2 text-xs sm:min-h-8"
              value={demo.account}
              onChange={(event) => void demo.switchAccount(event.target.value)}
            >
              {demo.accounts.map((account) => (
                <option key={account.email} value={account.email}>
                  {account.fullName} ({tEnum(account.role)})
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="font-mono" dir="ltr" title={words.version}>v{__APP_VERSION__}</span>
        <button type="button" className={link} onClick={() => window.confirm(words.resetConfirm) && demo?.reset()} data-testid="button-demo-reset">
          <RotateCcw className="w-3 h-3" /> {words.reset}
        </button>
        <a href="/" className={link}>{words.back}</a>
        <a href={`${repositoryUrl}/releases/latest`} className="inline-flex min-h-11 items-center gap-1 bg-[hsl(38_40%_92%)] px-2.5 py-1 font-medium text-[hsl(350_62%_16%)] transition-colors hover:bg-[hsl(40_58%_62%)] sm:min-h-0">
          {words.download} <ArrowUpRight className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
