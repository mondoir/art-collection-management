import { say } from "@/lib/i18n/phrase";
import type { UpdateStatus } from "./types";

const mib = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
export function HostRecovery({ updates }: { updates: UpdateStatus }) {
  const { capacity, recoveryProgress: receipt } = updates;
  const short = capacity && capacity.availableBytes < capacity.requiredBytes;
  return (
    <section
      className="space-y-2 rounded border border-border p-4 text-sm"
      aria-label={say("Host recovery")}
    >
      <h3 className="font-semibold">{say("Large collection recovery")}</h3>
      {capacity ? (
        <>
          <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            {Object.entries({
              Database: capacity.databaseBytes,
              Files: capacity.dataBytes,
              Required: capacity.requiredBytes,
              Available: capacity.availableBytes,
            }).map(([name, n]) => (
              <div key={name}>
                <dt className="text-muted-foreground">{name}</dt>
                <dd className="font-mono">{mib(n)}</dd>
              </div>
            ))}
          </dl>
          {short ? (
            <p role="alert" className="text-destructive">{say("Not enough recovery space. Free disk space and ask the operator to repeat the capacity check.")}</p>
          ) : (
            <p>{say("Host recovery selected. Staging does not save a local archive or install the release. The operator must drain access, capture the database and verify an isolated copy of all files before switching.")}</p>
          )}
        </>
      ) : (
        <p className="text-muted-foreground">{say("An upgrade normally starts with a complete backup. Your operator can copy the installation on the host instead, with")}{" "}
          <code>mondoir-v7 prepare-large</code>{" "}{say("on encrypted host storage. Then refresh the update check to review capacity.")}</p>
      )}
      {updates.updatePending && (
        <p>{say("You can withdraw a queued request before staging starts. During offline recovery only the operator can cancel before cutover.")}</p>
      )}
      {receipt && (
        <p role="status" className="break-words text-xs">{say("Last host report: v{version}, {state} at", { version: receipt.version, state: receipt.state })}{" "}
          {new Date(receipt.updatedAt).toLocaleString()}.{" "}
          {receipt.state === "committed"
            ? say("Verified recovery point")
            : say("Operation")}
          : <code>{receipt.point}</code>
        </p>
      )}
    </section>
  );
}
