import { useRef } from "react";
import { Loader2 } from "lucide-react";
import { Field } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";

interface ReauthModalProps {
  open: boolean;
  password: string;
  error: string | null;
  saving: boolean;
  onPasswordChange: (val: string) => void;
  onErrorChange: (val: string | null) => void;
  onClose: () => void;
  onSubmit: (password: string) => void;
}

export function ReauthModal({
  open,
  password,
  error,
  saving,
  onPasswordChange,
  onErrorChange,
  onClose,
  onSubmit,
}: ReauthModalProps) {
  const { t } = useAppRuntime();
  const dialogRef = useRef<HTMLDivElement>(null);

  if (!open) return null;

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reauth-dialog-title"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !saving) {
          onClose();
        } else if (e.key === "Tab" && dialogRef.current) {
          const focusables = Array.from(
            dialogRef.current.querySelectorAll<HTMLElement>(
              'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          );
          if (focusables.length > 0) {
            const first = focusables[0]!;
            const last = focusables[focusables.length - 1]!;
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first.focus();
            }
          }
        }
      }}
    >
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-xl space-y-4">
        <h2 id="reauth-dialog-title" className="text-base font-semibold">
          {t("confirm")}
        </h2>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {t("sysPolicyTitle")}
        </p>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!password) {
              onErrorChange(t("required"));
              return;
            }
            onSubmit(password);
          }}
        >
          <Field label={t("authCurrentPasswordLabel")}>
            <input
              type="password"
              autoComplete="current-password"
              autoFocus
              className="inp"
              value={password}
              onChange={(e) => onPasswordChange(e.target.value)}
              disabled={saving}
              data-testid="input-reauth-password"
            />
          </Field>
          {error && (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={saving || !password} data-testid="button-confirm-reauth">
              {saving ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : null}
              {t("confirm")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
