import { isRefused } from "@/lib/access";
import {useUtcRollover} from "./lib/use-utc-rollover";
import { lazy, Suspense, useState, useSyncExternalStore, type ReactNode } from "react";
import { sessionChanged, watchSession } from "@/lib/session-context";
import { SessionChanged } from "@/features/session/session-changed";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, Route, Switch, useLocation, Router as WouterRouter } from "wouter";
import { AnimatePresence } from "framer-motion";
import { currentUser } from "@/lib/current-user";
import { getGetCurrentUserQueryKey, useGetCurrentUser, useGetInstanceInfo, type InstanceInfo } from "@workspace/api-client-react";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Shell } from "@/components/shell";
import { Mark } from "@/components/brand-mark";
import { AuthGate, ChangePasswordGate } from "@/components/auth-gate";
import { OnboardingWizard } from "@/components/onboarding-wizard";
import { ErrorState, Page, PageHeader, SkeletonRows } from "@/components/kit";
import { AppRuntimeProvider, useAppRuntime } from "@/lib/settings-context";
import { DemoSandboxBanner } from "@/components/demo-sandbox-banner";

const IS_DEMO = import.meta.env.VITE_DEMO_MODE === "true";

const Dashboard = lazy(() => import("@/pages/dashboard"));
const IntakeWorkflow = lazy(() => import("@/pages/intake"));
const Catalogue = lazy(() => import("@/pages/catalogue"));
const ArtworkDetailPage = lazy(() => import("@/pages/artwork-detail"));
const Locations = lazy(() => import("@/pages/locations"));
const Scan = lazy(() => import("@/pages/scan"));
const WhatsNew = lazy(() => import("@/pages/whats-new"));
const Labels = lazy(() => import("@/pages/labels"));
const EntryExit = lazy(() => import("@/pages/entry-exit"));
const Condition = lazy(() => import("@/pages/condition"));
const Loans = lazy(() => import("@/pages/loans"));
const Valuations = lazy(() => import("@/pages/valuations"));
const Audit = lazy(() => import("@/pages/audit"));
const Governance = lazy(() => import("@/pages/governance"));
const InstitutionalRegisters = lazy(() => import("@/pages/institutional-registers"));
const Reports = lazy(() => import("@/pages/reports"));
const Settings = lazy(() => import("@/pages/settings"));
const EmailSettings = lazy(() => import("@/pages/email"));
const Users = lazy(() => import("@/pages/users"));
const Publishing = lazy(() => import("@/pages/publishing"));
const Migrations = lazy(() => import("@/pages/migrations"));
const SystemOps = lazy(() => import("@/pages/system-ops"));
const HelpPage = lazy(() => import("@/pages/help"));
const Legal = lazy(() => import("@/pages/legal"));
const Authorities = lazy(() => import("@/pages/authorities"));
const Exhibitions = lazy(() => import("@/pages/exhibitions"));
const NotFound = lazy(() => import("@/pages/not-found"));

const queryClient: QueryClient = new QueryClient({
  // The server is on the local network, so the browser's idea of being online says nothing.
  // Pausing requests would show an unreachable server as an empty collection.
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1, networkMode: "always" }, mutations: { networkMode: "always" } },
  queryCache: new QueryCache({
    // A session that ended elsewhere leads to sign-in, not to a list that will not load.
    onError: (error, query) => {
      const me = getGetCurrentUserQueryKey();
      // Nobody to sign out before sign-in: asking again there would only disturb the form.
      if (isUnauthorizedError(error) && query.queryKey[0] !== me[0] && queryClient.getQueryData(me)) void queryClient.invalidateQueries({ queryKey: me });
    },
  }),
});

function Router() {
  const [location] = useLocation();
  const { operator, t } = useAppRuntime();
  if (isRefused(location, operator))
    return (
      <Page>
        <PageHeader eyebrow={t("administration")} title={t("deniedTitle")} desc={t("deniedBody")} />
        <Link href="/" className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm">{t("returnToOverview")}</Link>
      </Page>
    );

  return (
    <RoutedErrorBoundary>
      <Suspense fallback={<Page><SkeletonRows rows={6} /></Page>}>
        <AnimatePresence mode="wait">
          {/* The System Center keeps drafts and a chosen backup while its sections change. */}
          <Switch key={location.startsWith("/system") ? "/system" : location}>
            <Route path="/" component={Dashboard} />
            <Route path="/intake" component={IntakeWorkflow} />
            <Route path="/catalogue" component={Catalogue} />
            <Route path="/catalogue/:id" component={ArtworkDetailPage} />
            <Route path="/locations" component={Locations} />
            <Route path="/entry-exit" component={EntryExit} />
            <Route path="/condition" component={Condition} />
            <Route path="/loans" component={Loans} />
            <Route path="/valuations" component={Valuations} />
            <Route path="/audit" component={Audit} />
            <Route path="/governance" component={Governance} />
            <Route path="/registers" component={InstitutionalRegisters} />
            <Route path="/reports" component={Reports} />
            <Route path="/publishing" component={Publishing} />
            <Route path="/users" component={Users} />
            <Route path="/settings" component={Settings} />
            <Route path="/email" component={EmailSettings} />
            <Route path="/migrations" component={Migrations} />
            <Route path="/system/:section?" component={SystemOps} />
            <Route path="/help" component={HelpPage} />
            <Route path="/scan" component={Scan} />
            <Route path="/whats-new" component={WhatsNew} />
            <Route path="/labels" component={Labels} />
            <Route path="/authorities/:id?" component={Authorities} />
            <Route path="/exhibitions/:id?" component={Exhibitions} />
            <Route path="/legal" component={Legal} />
            <Route component={NotFound} />
          </Switch>
        </AnimatePresence>
      </Suspense>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function isUnauthorizedError(err: unknown): boolean {
  const e = err as { status?: number; response?: { status?: number } } | null;
  const status = e?.status ?? e?.response?.status;
  return status === 401;
}

// A session opened elsewhere is refused from this network. Show sign-in, which says why.
function isNetworkDenied(err: unknown): boolean {
  const e = err as { status?: number; data?: { code?: string } } | null;
  return e?.status === 403 && e.data?.code === "NETWORK_DENIED";
}

function MainApp() {
  const auth = useGetCurrentUser({
    query: {
      queryKey: getGetCurrentUserQueryKey(),
      queryFn: currentUser,
      retry: (failureCount, err) => !isUnauthorizedError(err) && !isNetworkDenied(err) && failureCount < 4,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 5000),
      refetchOnWindowFocus: true,
    },
  });
  const changed = useSyncExternalStore(watchSession, sessionChanged);
  const { data, isLoading, isError, refetch } = useGetInstanceInfo({
    query: {
      retry: 4,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 5000),
      refetchOnWindowFocus: true,
      refetchInterval: 5 * 60 * 1000,
    },
  });
  if (changed) return <SessionChanged />;
  // Asking again after a refusal keeps the sign-in screen, and what is typed into it.
  if (isLoading || (auth.isLoading && !auth.errorUpdateCount))
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-sidebar text-sidebar-foreground">
        <div className="flex flex-col items-center gap-4">
          <Mark className="h-12 w-12 animate-pulse" />
          <span className="eyebrow !text-sidebar-foreground/60">Loading Mondoir Collection Manager</span>
        </div>
      </div>
    );
  if (isError || !data)
    return (
      <div className="grid min-h-[100dvh] place-items-center">
        <ErrorState onRetry={() => refetch()} />
      </div>
    );
  if (auth.isError && !isUnauthorizedError(auth.error) && !isNetworkDenied(auth.error)) {
    return (
      <div className="grid min-h-[100dvh] place-items-center">
        <ErrorState onRetry={() => void auth.refetch()} />
      </div>
    );
  }
  if (auth.isError || !auth.data) {
    return <AuthGate onAuthenticated={() => void auth.refetch()} />;
  }
  if ((auth.data.user as { mustChangePassword?: boolean }).mustChangePassword) {
    return <ChangePasswordGate email={auth.data.user.email} onChanged={() => void auth.refetch()} />;
  }
  return <OnboardingGate instanceInfo={data} />;
}

function OnboardingGate({ instanceInfo }: { instanceInfo: InstanceInfo }) {
  const { settings, operator } = useAppRuntime();
  const [dismissed, setDismissed] = useState(false);
  const onboardingCompleted = (settings as { onboardingCompleted?: boolean } | undefined)?.onboardingCompleted;
  const isSuperAdmin = operator?.user.role === "super_admin";
  // Setup stays open until it says it is finished, although saving it has already
  // marked the collection as set up.
  const [started, setStarted] = useState(false);
  const due = Boolean(settings) && onboardingCompleted === false && isSuperAdmin;
  if (due && !started) setStarted(true);

  if (!dismissed && settings && (due || (started && isSuperAdmin))) {
    return (
      <OnboardingWizard
        key={settings.currencyCode}
        currencyLocked={Boolean((settings as {currencyLocked?:boolean}).currencyLocked)}
        initialSymbol={settings.currencySymbol}
        initialCurrency={settings.currencyCode}
        initialOrgName={settings.organizationName || instanceInfo.organizationName || ""}
        onComplete={() => setDismissed(true)}
      />
    );
  }
  return (
    <div className="min-h-[100dvh] flex flex-col">
      {IS_DEMO && <DemoSandboxBanner />}
      <div className="flex-1 min-h-0">
        <Shell instanceInfo={instanceInfo}>
          <Router />
        </Shell>
      </div>
    </div>
  );
}

function App() {
  useUtcRollover(queryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AppRuntimeProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <MainApp />
          </WouterRouter>
        </AppRuntimeProvider>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
