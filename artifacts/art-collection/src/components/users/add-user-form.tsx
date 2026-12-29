import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { Field, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";
import { USER_ROLES, type UserRole } from "./roles";

export interface NewUser {
  fullName: string;
  email: string;
  role: UserRole;
  department: string | null;
}

export function AddUserForm({
  disabled,
  pending,
  error,
  onSubmit,
}: {
  disabled: boolean;
  pending: boolean;
  error: string | null;
  /** Resolves true once the account exists, so the fields can be cleared. */
  onSubmit: (user: NewUser, clear: () => void) => void;
}) {
  const { t, tEnum } = useAppRuntime();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>("registrar");
  const [department, setDepartment] = useState("");
  const clear = () => {
    setFullName("");
    setEmail("");
    setDepartment("");
  };
  return (
          <Panel title={t("usrAddTitle")} eyebrow={t("usrAddEyebrow")}>
            <form
              className="space-y-3.5 p-5"
              onSubmit={(e) => {
                e.preventDefault();
                onSubmit(
                  { fullName: fullName.trim(), email: email.trim().toLowerCase(), role, department: department.trim() || null },
                  clear,
                );
              }}
            >
              <Field label={t("usrFullName")}>
                <input className="inp" required value={fullName} onChange={(e) => setFullName(e.target.value)} disabled={disabled} data-testid="input-user-name" />
              </Field>
              <Field label={t("usrEmail")}>
                <input className="inp font-mono text-xs" dir="ltr" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={say("name@institution.org")} disabled={disabled} data-testid="input-user-email" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("usrRole")}>
                  <select className="inp" value={role} onChange={(e) => setRole(e.target.value as UserRole)} disabled={disabled} data-testid="select-user-role">
                    {USER_ROLES.map((r) => (
                      <option key={r.value} value={r.value}>{tEnum(r.value)}</option>
                    ))}
                  </select>
                </Field>
                <Field label={t("usrDepartment")}>
                  <input className="inp" value={department} onChange={(e) => setDepartment(e.target.value)} disabled={disabled} />
                </Field>
              </div>
              {error && (
                <div className="rounded border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive" data-testid="text-user-error">
                  {error}
                </div>
              )}
              <Button type="submit" className="w-full" disabled={disabled || pending} data-testid="button-add-user">
                {pending ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <UserPlus className="me-2 h-4 w-4" />}
                {t("usrAddBtn")}
              </Button>
            </form>
          </Panel>
  );
}
