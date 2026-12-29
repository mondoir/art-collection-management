import { ArrowUpRight, RotateCcw, ShieldCheck } from "lucide-react";
import { resetDemoStore } from "@/lib/demo-api";

export function DemoSandboxBanner() {
  return (
    <div className="bg-[hsl(350_62%_16%)] text-[hsl(38_40%_92%)] px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-[hsl(40_58%_62%)] shrink-0" />
        <span>Browser demo · Fictional records saved on this device. Do not enter private data.</span>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            resetDemoStore();
            window.location.reload();
          }}
          className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-white"
        >
          <RotateCcw className="w-3 h-3" /> Reset Data
        </button>
        <a href="/" className="underline underline-offset-4 hover:text-white">
          Back to Site
        </a>
        <a
          href="/#deploy"
          className="inline-flex items-center gap-1 bg-[hsl(38_40%_92%)] text-[hsl(350_62%_16%)] px-2.5 py-1 font-medium hover:bg-[hsl(40_58%_62%)] transition-colors"
        >
          Release status <ArrowUpRight className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
