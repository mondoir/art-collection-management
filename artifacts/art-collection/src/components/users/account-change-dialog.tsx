import { useEffect, useState } from "react";
import { DemoPasswordHint } from "@/components/demo-server-notice";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";
import { applyGuidebookOverrides, loadGuidebook, type GuidebookContent } from "@/lib/i18n/guidebook";
import { PERMISSIONS, ROLE_PERMISSIONS } from "../../../../../lib/role-permissions.mjs";
import type { AccountChange } from "./account-change";

const TITLES = {
  role: ["usrChangeRoleTitle", "usrChangeRoleBody"],
  suspend: ["usrSuspendTitle", "usrSuspendBody"],
  activate: ["usrActivateTitle", "usrActivateBody"],
  reset: ["usrResetTitle", "usrResetBody"],
  remove: ["usrRemoveTitle", "usrRemoveBody"],
  grant: ["usrGrantTitle", "usrGrantBody"],
} as const;

/** Mount with a fresh key for each change, so no password or error carries over. */
export function AccountChangeDialog({
  change,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  change: AccountChange;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (currentPassword: string) => void;
}) {
  const { t, tEnum, lang, settings } = useAppRuntime();
  const [password, setPassword] = useState("");
  const person = change.kind === "grant" ? change.user : change.account;
  const [title, body] = TITLES[change.kind];
  const [labels, setLabels] = useState<GuidebookContent["permissionLabels"] | null>(null);
  const overrides = (settings as { translationOverrides?: Record<string, Record<string, string>> } | undefined)
    ?.translationOverrides?.[lang];
  useEffect(() => {
    let current = true;
    void loadGuidebook(lang).then((book) => current && setLabels(applyGuidebookOverrides(book, overrides).permissionLabels));
    return () => {
      current = false;
    };
  }, [lang, overrides]);
  const differences = (gained: boolean) =>
    change.kind !== "role"
      ? []
      : PERMISSIONS.filter((key) => {
          const before = ROLE_PERMISSIONS[change.account.role as keyof typeof ROLE_PERMISSIONS]?.[key] ?? false;
          const after = ROLE_PERMISSIONS[change.role][key];
          return before !== after && after === gained;
        });
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onCancel()}>
      <DialogContent className="sm:max-w-md border-border bg-card text-foreground">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (password && !pending) onConfirm(password);
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-normal">{t(title)}</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
              {t(body, {
                name: person.fullName,
                email: person.email,
                ...(change.kind === "role" ? { from: tEnum(change.account.role), to: tEnum(change.role) } : {}),
              })}
            </DialogDescription>
          </DialogHeader>
          {([["usrGains", differences(true)], ["usrLoses", differences(false)]] as const).map(
            ([heading, keys]) =>
              keys.length > 0 && (
                <div key={heading} className="text-xs" data-testid={`list-${heading}`}>
                  <div className="font-medium">{t(heading)}</div>
                  <ul className="list-disc ps-4 text-muted-foreground">
                    {keys.map((key) => (
                      <li key={key}>{labels?.[key] ?? key}</li>
                    ))}
                  </ul>
                </div>
              ),
          )}
          <label className="block text-xs font-medium">
            {t("usrYourPassword")}
            <input
              className="inp mt-1"
              type="password"
              autoComplete="current-password"
              required
              maxLength={200}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              data-testid="input-confirm-password"
            />
          </label>
          <DemoPasswordHint />
          {error && (
            <div role="alert" className="rounded border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
              {error}
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" disabled={pending} onClick={onCancel} data-testid="button-confirm-cancel">
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              variant={change.kind === "remove" || change.kind === "suspend" ? "destructive" : "default"}
              disabled={pending || !password || (change.kind === "role" && !labels)}
              data-testid="button-confirm-accept"
            >
              {pending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("usrConfirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
