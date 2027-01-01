import { say } from "@/lib/i18n/phrase";
import { endSession } from "@/lib/sign-out";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Drawer from "@radix-ui/react-dialog";
import { SessionsDialog } from "@/components/users/sessions-dialog";
import { usePresence } from "@/hooks/use-presence";
import { Link, useLocation } from "wouter";
import { Menu, X, ShieldCheck, ArrowUpCircle, LogOut } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { type InstanceInfo } from "@workspace/api-client-react";
import { human } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { Mark } from "@/components/brand-mark";
import { ShellNav } from "@/components/shell-nav";
import { PasswordPrompt } from "@/features/confirm-password/prompt";

export function Shell({ instanceInfo, children }: { instanceInfo: InstanceInfo; children: ReactNode }) {
  const [loc] = useLocation();
  const [open, setOpen] = useState(false);
  // Escape goes back to the menu button. Following a link leaves focus on the new page.
  const menuButton = useRef<HTMLButtonElement>(null);
  const escaped = useRef(false);
  const [dismissedUpdate, setDismissedUpdate] = useState(false);
  const [appVersion, setAppVersion] = useState<string>(
    typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "",
  );
  const [updateBanner, setUpdateBanner] = useState<{
    currentVersion: string;
    latestVersion: string;
    updatePending?: boolean;
  } | null>(null);
  const { settings, operator, t, tEnum } = useAppRuntime();
  const qc = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);
  const [showSessions, setShowSessions] = useState(false);
  usePresence(Boolean(operator));

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await endSession(() => qc.clear());
    } catch {
      setSigningOut(false);
      // Never imply a sign-out that did not happen, above all on a shared computer.
      window.alert(t("usrSignOutFailed"));
    }
  };

  useEffect(() => {
    let cancelled = false;
    const apiBase = `${import.meta.env.BASE_URL}api`.replace(/\/\/api$/, "/api");
    // R11-10: Sync runtime version for ALL roles from /api/instance-info. The health answer names it only locally
    fetch(`${apiBase}/instance-info`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { appVersion?: string } | null) => {
        if (!cancelled && data?.appVersion) {
          setAppVersion(data.appVersion);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!operator?.permissions?.canManageSettings) return;
    let cancelled = false;
    const apiBase = `${import.meta.env.BASE_URL}api`.replace(/\/\/api$/, "/api");
    fetch(`${apiBase}/system/updates/status`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            shouldNotifyBanner?: boolean;
            releaseImportance?: string;
            currentVersion?: string;
            latestVersion?: string;
            updatePending?: boolean;
          } | null,
        ) => {
          if (cancelled || !data) return;
          if (data.currentVersion) {
            setAppVersion(data.currentVersion);
          }
          if (data.shouldNotifyBanner && data.latestVersion && data.currentVersion) {
            setUpdateBanner({
              currentVersion: data.currentVersion,
              latestVersion: data.latestVersion,
              updatePending: data.updatePending,
            });
          } else {
            setUpdateBanner(null);
          }
        },
      )
      .catch(() => {
        // Silent in offline / air-gapped environments
      });
    return () => {
      cancelled = true;
    };
  }, [operator?.permissions?.canManageSettings]);

  const nav = <ShellNav location={loc} onNavigate={() => setOpen(false)} />;

  const badge = (
    <div className="mx-3 mb-3 space-y-2">
      {operator && (
        operator.permissions.canManageUsers ? (
          <Link
            href="/users"
            onClick={() => setOpen(false)}
            data-testid="link-active-operator"
            className="block rounded border border-sidebar-border/80 bg-sidebar-accent/25 px-3 py-2 transition-colors hover:border-sidebar-primary/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[12px] font-medium text-sidebar-foreground">{operator.user.fullName}</span>
              <span className="text-[10px] text-sidebar-primary">{tEnum(operator.user.role)}</span>
            </div>
            <div className="truncate font-mono text-[10.5px] text-sidebar-foreground/55" dir="ltr">{operator.user.email}</div>
          </Link>
        ) : (
          <div
            data-testid="card-active-operator"
            className="block rounded border border-sidebar-border/80 bg-sidebar-accent/25 px-3 py-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[12px] font-medium text-sidebar-foreground">{operator.user.fullName}</span>
              <span className="text-[10px] text-sidebar-primary">{tEnum(operator.user.role)}</span>
            </div>
            <div className="truncate font-mono text-[10.5px] text-sidebar-foreground/55" dir="ltr">{operator.user.email}</div>
          </div>
        )
      )}
      {operator && (
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setShowSessions(true);
          }}
          data-testid="button-my-sessions"
          className="w-full text-center text-[11.5px] text-sidebar-foreground/70 underline-offset-4 hover:text-sidebar-foreground hover:underline"
        >
          {t("sesMine")}
        </button>
      )}
      {showSessions && <SessionsDialog onClose={() => setShowSessions(false)} />}
      {operator && import.meta.env.VITE_DEMO_MODE !== "true" && (
        <button
          type="button"
          onClick={() => void handleSignOut()}
          disabled={signingOut}
          data-testid="button-sign-out-sidebar"
          className="flex w-full items-center justify-center gap-2 rounded border lg:hidden border-sidebar-border/80 bg-sidebar-accent/20 px-3 py-2 text-[12px] font-medium text-sidebar-foreground/85 transition-colors hover:border-sidebar-primary/50 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground disabled:opacity-50"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>{signingOut ? say("Signing out...") : say("Sign out")}</span>
        </button>
      )}
      <Link
        href="/legal"
        data-testid="link-instance-info"
        onClick={() => setOpen(false)}
        className="block rounded border border-sidebar-border bg-sidebar-accent/40 p-3 transition-colors hover:border-sidebar-primary/50"
      >
        <div className="flex items-center gap-1.5 text-[12px] text-sidebar-foreground">
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[hsl(150_45%_50%)] opacity-50" />
            <span className="relative h-2 w-2 rounded-full bg-[hsl(150_45%_50%)]" />
          </span>
          <span className="shrink-0 font-medium">{say("Self-Hosted")}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-sidebar-foreground/75" dir="ltr">
            ELv2
          </span>
        </div>
        <div className="mt-1 truncate text-[11.5px] text-sidebar-foreground/60">{settings?.organizationName || instanceInfo.organizationName || say("Self-Hosted Collection")}</div>
        <div className="mt-0.5 text-[10.5px] text-sidebar-primary">
          {t("unlimitedLabel")}
        </div>
      </Link>
    </div>
  );

  const brand = (
    <Link href="/" className="flex items-center gap-3 px-6 py-5 text-sidebar-foreground" data-testid="link-home">
      <Mark />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-display text-xl leading-none">{t("brandName")}</span>
          <span
            className="rounded border border-sidebar-border/80 bg-sidebar-accent/50 px-1.5 py-0.5 font-mono text-[9.5px] leading-none text-sidebar-primary"
            dir="ltr"
            data-testid="badge-app-version-header"
          >
            v{appVersion}
          </span>
        </div>
        <div className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.2em] text-sidebar-foreground/70">
          {t("brandSub")}
        </div>
      </div>
    </Link>
  );

  return (
    <div className="flex min-h-[100dvh]">
      <a href="#main-content" onClick={(e) => { e.preventDefault(); document.getElementById("main-content")?.focus(); }} className="sr-only rounded bg-primary px-3 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[60]">{say("Skip to content")}</a>
      <aside className="sticky top-0 hidden h-[100dvh] w-64 shrink-0 flex-col bg-sidebar lg:flex">
        {brand}
        {nav}
        {badge}
      </aside>
      <PasswordPrompt />
      <Drawer.Root open={open} onOpenChange={setOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-black/40 lg:hidden" />
          <Drawer.Content className="fixed inset-y-0 start-0 z-50 flex w-72 max-w-[85vw] flex-col bg-sidebar lg:hidden" aria-describedby={undefined} id="mobile-menu" onEscapeKeyDown={() => { escaped.current = true; }} onCloseAutoFocus={(e) => { if (escaped.current) { e.preventDefault(); menuButton.current?.focus(); } escaped.current = false; }}>
            <Drawer.Title className="sr-only">{t("brandName")}</Drawer.Title>
            {brand}
            {nav}
            {badge}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-border bg-sidebar px-4 py-3 lg:hidden">
          <Link href="/" className="flex items-center gap-2.5 text-sidebar-foreground">
            <Mark className="h-8 w-8 shrink-0" />
            <div className="leading-none">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-lg leading-none">{t("brandName")}</span>
                <span
                  className="rounded border border-sidebar-border/80 bg-sidebar-accent/50 px-1.5 py-0.5 font-mono text-[9px] leading-none text-sidebar-primary"
                  dir="ltr"
                >
                  v{appVersion}
                </span>
              </div>
              <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.18em] text-sidebar-foreground/60">
                {t("brandSub")}
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-label={open ? say("Close navigation menu") : say("Open navigation menu")}
            aria-expanded={open}
            aria-controls={open ? "mobile-menu" : undefined}
            ref={menuButton}
            className="flex h-10 w-10 items-center justify-center rounded text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-testid="button-menu"
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        <div className="hidden items-center justify-end gap-4 border-b border-border/70 px-6 xl:px-10 py-2.5 lg:flex">
          <span className="eyebrow">{t("topStandard")}</span>
          <span className="h-3 w-px bg-border" />
          {operator?.permissions?.canManageSettings && settings ? (
            <Link href="/settings" className="font-mono text-xs text-muted-foreground hover:text-foreground">
              {[settings?.currencyCode === "AED" ? "\u20C3" : (settings?.currencySymbol || settings?.currencyCode), settings?.regionCountry].filter(Boolean).join(" : ")}
            </Link>
          ) : (
            <span className="font-mono text-xs text-muted-foreground">
              {[settings?.currencyCode === "AED" ? "\u20C3" : (settings?.currencySymbol || settings?.currencyCode), settings?.regionCountry].filter(Boolean).join(" : ")}
            </span>
          )}
          <span className="h-3 w-px bg-border" />
          <Link href="/legal" className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground" data-testid="link-instance-top">
            <ShieldCheck className="h-3.5 w-3.5 text-[hsl(168_40%_34%)]" />
            {tEnum(instanceInfo.serverMode)}
          </Link>
          {operator && import.meta.env.VITE_DEMO_MODE !== "true" && (
            <>
              <span className="h-3 w-px bg-border" />
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                data-testid="button-sign-out"
                className="inline-flex items-center gap-1.5 rounded border border-border/80 px-2.5 py-1 text-xs font-medium text-foreground/80 transition-colors hover:border-foreground/30 hover:bg-muted/60 hover:text-foreground disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{signingOut ? say("Signing out...") : say("Sign out")}</span>
              </button>
            </>
          )}
        </div>
        {updateBanner && !dismissedUpdate && (
          <div
            role="status"
            data-testid="banner-update-available"
            className="flex flex-wrap items-center justify-between gap-3 border-b border-primary/25 bg-primary/10 px-6 xl:px-10 py-2 text-xs text-foreground"
          >
            <div className="flex items-center gap-2">
              <ArrowUpCircle className="h-4 w-4 shrink-0 text-primary" />
              <span>
                <strong className="font-semibold">{say("Mondoir Collection Manager v{latestVersion}", { latestVersion: updateBanner.latestVersion })}
                </strong>{" "}{say("is available (currently running v{currentVersion}).", { currentVersion: updateBanner.currentVersion })}{" "}
                {updateBanner.updatePending
                  ? say("Upgrade is queued and being applied by the host updater.")
                  : say("Free self-hosted update under Elastic License 2.0.")}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Link
                href="/system/updates"
                className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                {updateBanner.updatePending ? say("View Progress") : say("Update Now")}
              </Link>
              <button
                type="button"
                onClick={() => setDismissedUpdate(true)}
                aria-label={say("Dismiss update notification")}
                className="rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        <main id="main-content" tabIndex={-1} className="flex-1 outline-none">{children}</main>
        <footer className="border-t border-border/70 px-6 md:px-10 py-3 text-[11px] text-muted-foreground flex flex-wrap items-center justify-between gap-2">
          <span>{t("footerLegalNotice")}</span>
          <div className="flex items-center gap-3">
            <span className="font-mono text-[10.5px] text-muted-foreground" dir="ltr" data-testid="badge-app-version-footer">
              v{appVersion}
            </span>
            <span className="h-3 w-px bg-border" />
            <Link href="/legal" className="underline underline-offset-4 hover:text-foreground">{t("navLegal")}</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
