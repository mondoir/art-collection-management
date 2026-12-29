import { serverText } from "@/lib/i18n/phrase";
import { useAppRuntime } from "@/lib/settings-context";
import type { BackupSnapshot } from "./types";

export function ReplicaStatus({ snapshot }: { snapshot: BackupSnapshot }) {
  const { t } = useAppRuntime();
  const { replicationState: state, retentionVerifiedAt, replicationIssue } = snapshot;
  const pending = state === "pending";
  const earlier = state === "verified" && snapshot.currentDestination === false;
  return (
    <p className={`mt-1 text-xs ${pending ? "text-destructive" : "text-muted-foreground"}`} role={pending ? "status" : undefined}>
      {state === "local" && t("sysLocalOnly")}
      {state === "unverified" && t("sysCopyUnverified")}
      {state === "verified" && retentionVerifiedAt && t(earlier ? "sysCopyEarlier" : "sysCopyVerified", { time: new Date(retentionVerifiedAt).toLocaleString() })}
      {pending && t("sysCopyPending", { issue: replicationIssue ? serverText(replicationIssue) : "…" })}
    </p>
  );
}
