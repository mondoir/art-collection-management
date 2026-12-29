import { say, serverText } from "@/lib/i18n/phrase";
import { useState } from "react";
import { Link } from "wouter";
import { ShieldCheck, Trash2, KeyRound } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NetworkPolicyPanel } from "@/components/users/network-policy-panel";
import { PresenceLabel } from "@/components/users/presence-label";
import { SessionPolicyPanel } from "@/components/users/session-policy-panel";
import { SessionsDialog } from "@/components/users/sessions-dialog";
import { sessionApi, type PresenceSummary } from "@/lib/session-api";

import {
  useCreateOrgUser,
  useUpdateOrgUser,
  useDeleteOrgUser,
  getListOrgUsersQueryKey,
} from "@workspace/api-client-react";
import { Page, PageHeader, Panel, Pill, ResponsiveTable, Th, Td, SkeletonRows, ErrorState } from "@/components/kit";
import { getCsrfToken } from "@/components/auth-gate";
import { AccountChangeDialog } from "@/components/users/account-change-dialog";
import type { Account, AccountChange } from "@/components/users/account-change";
import { AddUserForm, type NewUser } from "@/components/users/add-user-form";
import { IssuedCredentialsPanel, type IssuedCredentials } from "@/components/users/issued-credentials";
import { USER_ROLES, type UserRole } from "@/components/users/roles";
import { TablePaginationFooter, TableSearchBar } from "@/components/table-controls";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAppRuntime } from "@/lib/settings-context";
import { usePages } from "@/features/paging/use-pages";
import { errMsg, fmtDate, human } from "@/lib/format";

const IS_DEMO = import.meta.env.VITE_DEMO_MODE === "true";

export default function Users() {
  const { operator, t, tEnum } = useAppRuntime();
  const canManage = operator?.permissions.canManageUsers ?? false;
  const pg = usePages("users", {}, canManage);
  const { isLoading, isError, refetch } = pg;
  const qc = useQueryClient();
  const { toast } = useToast();
  const ROLES = USER_ROLES.map((r) => ({
    value: r.value,
    label: tEnum(r.value),
    desc: t(r.descKey),
  }));

  const [formError, setFormError] = useState<string | null>(null);
  const [issuedCreds, setIssuedCreds] = useState<IssuedCredentials | null>(null);
  const [change, setChange] = useState<AccountChange | null>(null);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const ask = (next: AccountChange | null) => {
    setChangeError(null);
    setChange(next);
  };
  const reload = () => qc.invalidateQueries({ queryKey: getListOrgUsersQueryKey() });
  // Keep the dialog open with the reason, and show the account as it now is.
  const failed = (e: unknown) => {
    setChangeError(errMsg(e));
    void reload();
  };

  // Polling reads never renew a session, so watching this page keeps nobody signed in.
  const { data: presence } = useQuery({
    queryKey: ["presence"],
    queryFn: () => sessionApi<PresenceSummary[]>("/users/presence"),
    enabled: canManage && !IS_DEMO,
    refetchInterval: 30_000,
  });
  const [viewing, setViewing] = useState<{ id: number; fullName: string } | null>(null);

  const resetPassword = async (account: Account, currentPassword: string) => {
    setResetting(true);
    try {
      const csrfToken = getCsrfToken();
      const apiBase = `${import.meta.env.BASE_URL}api`.replace(/\/\/api$/, "/api");
      const res = await fetch(`${apiBase}/users/${account.id}/reset-password`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}) },
        body: JSON.stringify({ currentPassword, expectedRevision: account.securityRevision }),
      });
      const data = (await res.json().catch(() => ({}))) as { temporaryPassword?: string; error?: string };
      if (!res.ok || !data.temporaryPassword) throw new Error(serverText(data.error ?? "") || say("Password reset failed."));
      setIssuedCreds({ fullName: account.fullName, email: account.email, temporaryPassword: data.temporaryPassword, reason: "reset" });
      ask(null);
      void reload();
    } catch (e) {
      failed(e);
    } finally {
      setResetting(false);
    }
  };

  const createUser = useCreateOrgUser();
  const create = (user: NewUser, clear: () => void, currentPassword?: string) =>
    createUser.mutate(
      { data: { ...user, ...(currentPassword ? { currentPassword } : {}) } },
      {
        onSuccess: (u) => {
          setFormError(null);
          clear();
          ask(null);
          const temporaryPassword = (u as { temporaryPassword?: string }).temporaryPassword;
          if (temporaryPassword)
            setIssuedCreds({ fullName: u.fullName, email: u.email, temporaryPassword, reason: "created" });
          void reload();
          toast({ title: t("usrToastAdded"), description: `${u.fullName} (${u.email}) - ${tEnum(u.role)}` });
        },
        onError: (e) => (currentPassword ? failed(e) : setFormError(errMsg(e))),
      },
    );

  const updateUser = useUpdateOrgUser();
  const deleteUser = useDeleteOrgUser();
  const done = (title: string) => () => {
    ask(null);
    void reload();
    toast({ title });
  };
  const confirm = (currentPassword: string) => {
    if (!change) return;
    setChangeError(null);
    if (change.kind === "grant") return create(change.user, change.clear, currentPassword);
    const { id, securityRevision: expectedRevision } = change.account;
    if (change.kind === "reset") return void resetPassword(change.account, currentPassword);
    if (change.kind === "remove")
      return deleteUser.mutate(
        { id, data: { expectedRevision, currentPassword } },
        { onSuccess: done(t("usrToastDeleted")), onError: failed },
      );
    const data =
      change.kind === "role" ? { role: change.role } : { status: change.kind === "suspend" ? ("suspended" as const) : ("active" as const) };
    updateUser.mutate(
      { id, data: { ...data, expectedRevision, currentPassword } },
      { onSuccess: done(t("usrToastUpdated")), onError: failed },
    );
  };

  if (!operator) {
    return (
      <Page>
        <SkeletonRows rows={5} />
      </Page>
    );
  }

  if (!canManage) {
    return (
      <Page>
        <PageHeader
          eyebrow={t("usrEyebrow")}
          title={t("settingsAdminBlockedTitle")}
          desc={t("settingsAdminBlockedDesc", { role: tEnum(operator?.user.role) })}
        />
        <div className="max-w-xl rounded border border-destructive/30 bg-destructive/5 p-6 space-y-4">
          <p className="text-sm text-destructive">{t("settingsAdminBlockedDesc", { role: tEnum(operator?.user.role) })}</p>
          <Link href="/">
            <Button variant="outline" size="sm">
              {t("settingsAdminBlockedAction")}
            </Button>
          </Link>
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        eyebrow={t("usrEyebrow")}
        title={t("usrTitle")}
        desc={t("usrDesc")}
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded border border-border bg-card px-5 py-3.5">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-4 w-4 text-accent" />
          <div className="text-sm">
            <span className="font-medium">{say("Local Institutional Access Control")}</span>{" "}
            <span className="text-muted-foreground">{say("(Self-Hosted · Elastic License 2.0)")}</span>
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>{t("usrActiveUsers")} {pg.totalItems}</span>
          <span>·</span>
          <span className="text-[hsl(168_40%_34%)]">{t("usrUnlimitedSeats")}</span>
        </div>
      </div>

      {issuedCreds && (
        <IssuedCredentialsPanel
          key={issuedCreds.temporaryPassword}
          issuedCreds={issuedCreds}
          onDismiss={() => setIssuedCreds(null)}
        />
      )}

      <div className="grid gap-5">
        <Panel title={t("usrDirTitle")} eyebrow={t("usrDirEyebrow")} className="min-w-0">
          {isLoading ? (
            <SkeletonRows rows={5} />
          ) : isError ? (
            <ErrorState onRetry={() => refetch()} />
          ) : (
            <div>
              <TableSearchBar query={pg.query} onChange={pg.setQuery} placeholder={say("Search name, email, role, or department...")} total={pg.totalItems} />
              <ResponsiveTable>
                <table className="w-full">
                  <thead className="border-b border-border bg-muted/40">
                    <tr>
                      <Th>{t("usrColUser")}</Th>
                      <Th>{t("usrColRole")}</Th>
                      <Th>{t("status")}</Th>
                      <Th>{t("sesColumn")}</Th>
                      <Th>{t("usrColLastLogin")}</Th>
                      <Th className="text-end">{t("actions")}</Th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pg.pageItems.map((u) => {
                    const isSelf = operator?.user.id === u.id;
                    return (
                      <tr key={u.id} data-testid={`row-user-${u.id}`}>
                        <Td>
                          <div className="font-medium">
                            {u.fullName}{" "}
                            {isSelf && (
                              <span className="ms-1 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] text-accent">
                                {t("sesThis")}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-xs text-muted-foreground" dir="ltr">{u.email}</div>
                          {u.department && <div className="text-xs text-muted-foreground">{u.department}</div>}
                        </Td>
                        <Td>
                          {canManage && !isSelf ? (
                            <select
                              className="inp !h-8 !py-1 text-xs"
                              aria-label={`${t("usrColRole")}: ${u.fullName}`}
                              value={u.role}
                              // Stays on the current role until the change is confirmed and reloaded.
                              onChange={(e) => ask({ kind: "role", account: u, role: e.target.value as UserRole })}
                            >
                              {ROLES.map((r) => (
                                <option key={r.value} value={r.value}>{tEnum(r.value)}</option>
                              ))}
                            </select>
                          ) : (
                            <Pill value={u.role} />
                          )}
                        </Td>
                        <Td>
                          <Pill value={u.status} />
                        </Td>
                        <Td>
                          <button
                            type="button"
                            className="text-start text-xs underline-offset-4 hover:underline"
                            onClick={() => setViewing({ id: u.id, fullName: u.fullName })}
                            data-testid={`button-sessions-${u.id}`}
                          >
                            <PresenceLabel summary={presence?.find((p) => p.userId === u.id)} />
                          </button>
                        </Td>
                        <Td className="font-mono text-xs text-muted-foreground" dir="ltr">
                          {u.lastLoginAt ? fmtDate(u.lastLoginAt, "d MMM, HH:mm") : t("never")}
                        </Td>
                        <Td className="text-end">
                          <div className="flex items-center justify-end gap-1.5">
                            {canManage && !isSelf && (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => ask({ kind: "reset", account: u })}
                                  data-testid={`button-reset-password-${u.id}`}
                                  title={say("Issue a new one-time temporary password (offline)")}
                                >
                                  <KeyRound className="me-1 h-3.5 w-3.5" />{say("Reset Password")}</Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => ask({ kind: u.status === "active" ? "suspend" : "activate", account: u })}
                                >
                                  {u.status === "active" ? t("usrSuspend") : t("usrActivate")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-destructive hover:text-destructive"
                                  aria-label={t("usrRemoveTitle")}
                                  title={t("usrRemoveTitle")}
                                  onClick={() => ask({ kind: "remove", account: u })}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                  </tbody>
                </table>
              </ResponsiveTable>
              <TablePaginationFooter page={pg.page} totalPages={pg.totalPages} pageSize={pg.pageSize} totalItems={pg.totalItems} startIndex={pg.startIndex} endIndex={pg.endIndex} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} />
            </div>
          )}
        </Panel>

        <div className="grid items-start gap-5 lg:grid-cols-2 xl:grid-cols-3">
          {canManage && !IS_DEMO && <SessionPolicyPanel />}
          {operator.permissions.canManageSettings && !IS_DEMO && <NetworkPolicyPanel />}
          <AddUserForm
            disabled={!canManage}
            pending={createUser.isPending}
            error={formError}
            onSubmit={(user, clear) => {
              setFormError(null);
              if (user.role === "super_admin") ask({ kind: "grant", user, clear });
              else create(user, clear);
            }}
          />

          <Panel title={t("usrMatrixTitle")} eyebrow={t("usrMatrixEyebrow")}>
            <ul className="divide-y divide-border p-4 text-xs">
              {ROLES.map((r) => (
                <li key={r.value} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-2 font-medium text-foreground">
                    <ShieldCheck className="h-3.5 w-3.5 text-accent" />
                    {tEnum(r.value)}
                  </div>
                  <p className="mt-1 text-muted-foreground">{r.desc}</p>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      {viewing && <SessionsDialog account={viewing} onClose={() => setViewing(null)} />}

      {change && (
        <AccountChangeDialog
          key={`${change.kind}-${change.kind === "grant" ? change.user.email : change.account.id}`}
          change={change}
          pending={createUser.isPending || updateUser.isPending || deleteUser.isPending || resetting}
          error={changeError}
          onCancel={() => ask(null)}
          onConfirm={confirm}
        />
      )}
    </Page>
  );
}
