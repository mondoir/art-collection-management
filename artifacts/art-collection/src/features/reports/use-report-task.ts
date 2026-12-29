import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { useAppRuntime } from "@/lib/settings-context";
import { PRINT_LIMIT } from "./produce";
import { ReportError } from "./verify";

const messages = {
  interrupted: "reportInterrupted",
  damaged: "reportDamaged",
  tooLong: "reportTooLong",
  unavailable: "reportUnavailable",
} as const;
/** One report at a time: running, cancelled by the user or by leaving, or explained. */
export function useReportTask() {
  const { t } = useAppRuntime();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController>(null);
  const cancel = useCallback(() => running.current?.abort(), []);
  useEffect(() => cancel, [cancel]);
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    const task = new AbortController();
    running.current = task;
    setBusy(true);
    try {
      await work(task.signal);
    } catch (error) {
      if (task.signal.aborted) return;
      const fault = error instanceof ReportError ? error.fault : "unavailable";
      toast({
        title: t(messages[fault], { limit: PRINT_LIMIT }),
        variant: "destructive",
      });
      if (!(error instanceof ReportError)) console.error(error);
    } finally {
      setBusy(false);
    }
  }
  return { busy, run, cancel };
}
