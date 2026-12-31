import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  GitBranch,
  Layers,
  ListChecks,
  Lock,
  Search,
  Shield,
  Users,
  XCircle,
} from "lucide-react";
import { say } from "@/lib/i18n/phrase";
import { Page, PageHeader, Panel, SkeletonRows } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { PERMISSIONS, ROLE_PERMISSIONS } from "../../../../lib/role-permissions.mjs";
import { useAppRuntime } from "@/lib/settings-context";
import { loadGuidebook, applyGuidebookOverrides, type GuideRole, type GuidebookContent } from "@/lib/i18n/guidebook";

const ROLE_ORDER: GuideRole[] = ["super_admin", "registrar", "curator", "conservator", "viewer"];

function normalizeGuideRole(raw?: string | null): GuideRole {
  if (raw === "super_admin" || raw === "registrar" || raw === "curator" || raw === "conservator" || raw === "viewer") {
    return raw;
  }
  return "viewer";
}

export default function HelpPage() {
  const { lang, operator, settings, t, tEnum } = useAppRuntime();
  const [content, setContent] = useState<GuidebookContent | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [search, setSearch] = useState("");
  const [roleScopeOnly, setRoleScopeOnly] = useState(true);

  const activeRole = normalizeGuideRole(operator?.user.role);
  const isSuperAdmin = activeRole === "super_admin";
  const langOverrides = (settings as { translationOverrides?: Record<string, Record<string, string>> } | undefined)?.translationOverrides?.[lang];

  useEffect(() => {
    let cancelled = false;
    setLoadFailed(false);
    void loadGuidebook(lang)
      .then((loaded) => {
        if (!cancelled) setContent(applyGuidebookOverrides(loaded, langOverrides));
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [lang, langOverrides, retryTick]);

  const query = search.trim().toLowerCase();

  const visibleWorkflows = useMemo(() => {
    if (!content) return [];
    return content.workflows.filter((wf) => {
      if (roleScopeOnly && !wf.roles.includes(activeRole)) return false;
      if (!isSuperAdmin && wf.roles.length === 1 && wf.roles[0] === "super_admin") return false;
      if (!query) return true;
      const hay = `${wf.title} ${wf.approvalChain} ${wf.steps.join(" ")}`.toLowerCase();
      return hay.includes(query);
    });
  }, [content, roleScopeOnly, activeRole, isSuperAdmin, query]);

  const visiblePages = useMemo(() => {
    if (!content) return [];
    return content.pages.filter((p) => {
      if (!isSuperAdmin && p.adminOnly) return false;
      if (roleScopeOnly && !p.roles.includes(activeRole)) return false;
      if (!query) return true;
      const hay = `${p.menuName} ${p.route} ${p.code} ${p.summary} ${p.whatIsHere.join(" ")} ${p.formsAndElements.join(" ")} ${p.approvalsAndRules ?? ""}`.toLowerCase();
      return hay.includes(query);
    });
  }, [content, roleScopeOnly, activeRole, isSuperAdmin, query]);

  const visibleHowTos = useMemo(() => {
    if (!content) return [];
    return content.howTos.filter((ht) => {
      if (!isSuperAdmin && ht.adminOnly) return false;
      if (roleScopeOnly && !ht.roles.includes(activeRole)) return false;
      if (!query) return true;
      const hay = `${ht.title} ${ht.steps.join(" ")}`.toLowerCase();
      return hay.includes(query);
    });
  }, [content, roleScopeOnly, activeRole, isSuperAdmin, query]);

  const visibleRoles = useMemo(() => {
    if (!content) return [];
    if (!query) return content.roles;
    return content.roles.filter((r) => {
      const hay = `${r.role} ${tEnum(r.role)} ${r.summary} ${r.responsibilities.join(" ")}`.toLowerCase();
      return hay.includes(query);
    });
  }, [content, query, tEnum]);

  if (loadFailed) {
    return (
      <Page>
        <PageHeader eyebrow={t("helpEyebrow")} title={t("helpTitle")} desc={t("helpDesc")} />
        <div className="max-w-lg rounded border border-destructive/30 bg-destructive/5 p-5 space-y-3">
          <p className="text-sm text-destructive">{t("teToastNetworkError")}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setRetryTick((n) => n + 1)}>
            {t("retry")}
          </Button>
        </div>
      </Page>
    );
  }

  if (!content) {
    return (
      <Page>
        <SkeletonRows rows={6} />
      </Page>
    );
  }

  const hasAnyResults =
    visibleWorkflows.length > 0 || visiblePages.length > 0 || visibleHowTos.length > 0 || visibleRoles.length > 0;

  return (
    <Page>
      <PageHeader eyebrow={t("helpEyebrow")} title={t("helpTitle")} desc={t("helpDesc")} />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-4">
        <div className="flex items-center gap-2.5 text-sm">
          <Shield className="h-4 w-4 text-primary shrink-0" />
          <span className="text-muted-foreground">{t("helpYourRole")}:</span>
          <span className="rounded bg-primary/10 px-2.5 py-0.5 font-medium text-primary">
            {tEnum(activeRole)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 basis-full sm:basis-auto sm:flex-1 sm:justify-end min-w-0">
          <div className="relative basis-full sm:basis-auto sm:flex-1 sm:max-w-md sm:min-w-[200px]">
            <Search className="pointer-events-none h-3.5 w-3.5 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              className="inp ps-9"
              aria-label={t("helpSearchPlaceholder")}
              placeholder={t("helpSearchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="inline-flex rounded border border-border bg-background p-0.5">
            <Button
              type="button"
              size="sm"
              variant={roleScopeOnly ? "default" : "ghost"}
              className="h-7 text-xs"
              onClick={() => setRoleScopeOnly(true)}
            >
              {t("helpOnlyForMyRole")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={!roleScopeOnly ? "default" : "ghost"}
              className="h-7 text-xs"
              onClick={() => setRoleScopeOnly(false)}
            >
              {t("helpAllSections")}
            </Button>
          </div>
        </div>
      </div>

      {!hasAnyResults ? (
        <div className="rounded-md border border-border bg-card p-10 text-center text-sm text-muted-foreground">
          {t("helpNoMatches")}
        </div>
      ) : (
        <div className="space-y-6">
          {/* 1. Who's Who & Institutional Permissions Matrix */}
          {visibleRoles.length > 0 && (
            <Panel title={t("helpRoleMatrixTitle")} eyebrow={t("helpRoleMatrixEyebrow")}>
              <div className="p-5 space-y-5">
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {visibleRoles.map((r) => {
                    const isMe = r.role === activeRole;
                    return (
                      <div
                        key={r.role}
                        className={`rounded-md border p-4 space-y-2 ${
                          isMe ? "border-primary bg-primary/[0.04]" : "border-border bg-background/60"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 font-medium text-sm text-foreground">
                            <Users className="h-4 w-4 text-primary shrink-0" />
                            {tEnum(r.role)}
                          </span>
                          {isMe && (
                            <span className="rounded bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">
                              {t("helpYourRole")}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground leading-relaxed">{r.summary}</p>
                        <ul className="space-y-1 text-xs text-foreground/90 list-disc ps-4">
                          {r.responsibilities.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>

                <div className="overflow-x-auto rounded border border-border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/50">
                        <th className="p-2.5 text-start font-medium text-muted-foreground">{t("helpRoleMatrixEyebrow")}</th>
                        {ROLE_ORDER.map((role) => (
                          <th
                            key={role}
                            className={`p-2.5 text-center font-medium ${
                              role === activeRole ? "text-primary bg-primary/10" : "text-muted-foreground"
                            }`}
                          >
                            {tEnum(role)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {PERMISSIONS.map((pk) => (
                        <tr key={pk}>
                          <td className="p-2.5 font-medium text-foreground">{content.permissionLabels[pk]}</td>
                          {ROLE_ORDER.map((role) => {
                            const allowed = ROLE_PERMISSIONS[role][pk];
                            return (
                              <td
                                key={role}
                                className={`p-2.5 text-center ${role === activeRole ? "bg-primary/[0.04]" : ""}`}
                                aria-label={allowed ? t("helpPermissionsYes") : t("helpPermissionsNo")}
                              >
                                {allowed ? (
                                  <CheckCircle2 className="h-4 w-4 text-emerald-600 inline-block" />
                                ) : (
                                  <XCircle className="h-4 w-4 text-muted-foreground inline-block" />
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Panel>
          )}

          {/* 2. End-to-End Workflows & Approvals */}
          {visibleWorkflows.length > 0 && (
            <Panel title={t("helpWorkflowsTitle")} eyebrow={say("Registrar Procedures")}>
              <div className="grid gap-4 p-5 lg:grid-cols-2">
                {visibleWorkflows.map((wf) => (
                  <div key={wf.id} className="rounded-md border border-border bg-background/60 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <GitBranch className="h-4 w-4 text-primary shrink-0" />
                        {wf.title}
                      </h3>
                    </div>
                    <ol className="space-y-1.5 text-xs text-foreground/90 list-decimal ps-5 leading-relaxed">
                      {wf.steps.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ol>
                    <div className="rounded bg-muted/60 px-3 py-2 text-xs text-muted-foreground leading-relaxed">
                      {wf.approvalChain}
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          {/* 3. Pages, Menus & Forms Reference */}
          {visiblePages.length > 0 && (
            <Panel title={t("helpPagesTitle")} eyebrow={t("helpQuickJump")}>
              <div className="grid gap-4 p-5 md:grid-cols-2">
                {visiblePages.map((p) => {
                  const canOpen = p.roles.includes(activeRole) && (!p.adminOnly || isSuperAdmin);
                  return (
                    <div key={p.id} className="rounded-md border border-border bg-background/60 p-4 flex flex-col justify-between gap-3">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                              {p.code}
                            </span>
                            <h3 className="text-sm font-medium text-foreground flex items-center gap-1.5">
                              <Layers className="h-3.5 w-3.5 text-primary shrink-0" />
                              {p.menuName}
                            </h3>
                          </div>
                          {p.adminOnly && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                              <Lock className="h-3 w-3" />
                              {t("helpAdminOnlyBadge")}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground leading-relaxed">{p.summary}</p>
                        <ul className="space-y-1 text-xs text-foreground/90 list-disc ps-4">
                          {p.whatIsHere.map((w, idx) => (
                            <li key={idx}>{w}</li>
                          ))}
                        </ul>
                        <div className="text-[11px] text-muted-foreground pt-1 border-t border-border/60">
                          {p.formsAndElements.join(" • ")}
                        </div>
                        {p.approvalsAndRules && (
                          <div className="text-[11px] text-primary/90 font-medium">{p.approvalsAndRules}</div>
                        )}
                      </div>
                      {canOpen && (
                        <div className="pt-1">
                          <Link href={p.route} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>{p.menuName}</span>
                            <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                          </Link>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Panel>
          )}

          {/* 4. Step-by-Step How-To Guides */}
          {visibleHowTos.length > 0 && (
            <Panel title={t("helpHowToTitle")} eyebrow={say("How-To")}>
              <div className="grid gap-4 p-5 lg:grid-cols-2">
                {visibleHowTos.map((ht) => (
                  <div key={ht.id} className="rounded-md border border-border bg-background/60 p-4 space-y-2.5">
                    <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
                      <ListChecks className="h-4 w-4 text-primary shrink-0" />
                      {ht.title}
                    </h3>
                    <ol className="space-y-1.5 text-xs text-foreground/90 list-decimal ps-5 leading-relaxed">
                      {ht.steps.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </div>
      )}
    </Page>
  );
}
