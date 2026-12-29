import { purgeDrafts } from "@/lib/drafts";
import { useCallback, useState } from "react";
import { RestoreOutcome } from "./restore-outcome";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";

// A restore ends the session and reloads the page. What happened is kept for this tab.
const KEY = "mcm.restoreReceipt";

export function saveReceipt(message: string) {
  // Drafts describe the collection that was just replaced.
  purgeDrafts();
  sessionStorage.setItem(KEY, JSON.stringify({ message, at: new Date().toISOString() }));
}
function read(): { message: string; at: string } | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

export function RestoreReceipt() {
  const { t } = useAppRuntime();
  const [receipt, setReceipt] = useState(read);
  const settled = useCallback(() => setReceipt(read()), []);
  return (
    <>
      <RestoreOutcome onSettled={settled} />
      {receipt && (
    <div role="status" className="mb-4 space-y-2 rounded border border-primary/30 bg-primary/10 p-4 text-sm text-foreground" data-testid="restore-receipt">
      <p className="font-medium">{t("sysReceipt")} · {new Date(receipt.at).toLocaleString()}</p>
      <p className="break-words">{receipt.message}</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          sessionStorage.removeItem(KEY);
          setReceipt(null);
        }}
      >
        {t("sysDismiss")}
      </Button>
    </div>
      )}
    </>
  );
}
