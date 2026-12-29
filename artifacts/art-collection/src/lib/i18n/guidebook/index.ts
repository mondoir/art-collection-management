import type { GuidebookContent } from "./types";

export type {
  GuideRole,
  GuideRoleDescription,
  GuideWorkflow,
  GuidePageEntry,
  GuideHowTo,
  GuidebookContent,
} from "./types";

const CACHE = new Map<string, GuidebookContent>();

/**
 * R18-07: Normalize every locale guidebook against the canonical English schema
 * so all 8 built-in locales and custom languages share the exact same 191 semantic keys
 * (0 missing English keys) and every gb.* override applies deterministically.
 */
export function normalizeGuidebookToCanonical(
  localeGb: GuidebookContent,
  canonicalEn: GuidebookContent,
): GuidebookContent {
  const roleMap = new Map(localeGb.roles.map((r) => [r.role, r]));
  const wfMap = new Map(localeGb.workflows.map((w) => [w.id, w]));
  const pageMap = new Map(localeGb.pages.map((p) => [p.id, p]));
  const htMap = new Map(localeGb.howTos.map((h) => [h.id, h]));
  const mergeList = (loc: string[] | undefined, en: string[]) =>
    en.map((enItem, i) => (loc?.[i] && loc[i]!.trim() ? loc[i]! : enItem));

  return {
    roles: canonicalEn.roles.map((enR) => {
      const loc = roleMap.get(enR.role);
      return {
        ...enR,
        summary: loc?.summary?.trim() || enR.summary,
        responsibilities: mergeList(loc?.responsibilities, enR.responsibilities),
      };
    }),
    workflows: canonicalEn.workflows.map((enW) => {
      const loc = wfMap.get(enW.id);
      return {
        ...enW,
        title: loc?.title?.trim() || enW.title,
        approvalChain: loc?.approvalChain?.trim() || enW.approvalChain,
        steps: mergeList(loc?.steps, enW.steps),
      };
    }),
    pages: canonicalEn.pages.map((enP) => {
      const loc = pageMap.get(enP.id);
      return {
        ...enP,
        menuName: loc?.menuName?.trim() || enP.menuName,
        summary: loc?.summary?.trim() || enP.summary,
        approvalsAndRules: enP.approvalsAndRules
          ? (loc?.approvalsAndRules?.trim() || enP.approvalsAndRules)
          : undefined,
        whatIsHere: mergeList(loc?.whatIsHere, enP.whatIsHere),
        formsAndElements: mergeList(loc?.formsAndElements, enP.formsAndElements),
      };
    }),
    howTos: canonicalEn.howTos.map((enH) => {
      const loc = htMap.get(enH.id);
      return {
        ...enH,
        title: loc?.title?.trim() || enH.title,
        steps: mergeList(loc?.steps, enH.steps),
      };
    }),
    permissionLabels: {
      canMutateCatalogue: localeGb.permissionLabels?.canMutateCatalogue?.trim() || canonicalEn.permissionLabels.canMutateCatalogue,
      canLogCondition: localeGb.permissionLabels?.canLogCondition?.trim() || canonicalEn.permissionLabels.canLogCondition,
      canManageLoans: localeGb.permissionLabels?.canManageLoans?.trim() || canonicalEn.permissionLabels.canManageLoans,
      canViewValuations: localeGb.permissionLabels?.canViewValuations?.trim() || canonicalEn.permissionLabels.canViewValuations,
      canViewAuditLogs: localeGb.permissionLabels?.canViewAuditLogs?.trim() || canonicalEn.permissionLabels.canViewAuditLogs,
      canManageUsers: localeGb.permissionLabels?.canManageUsers?.trim() || canonicalEn.permissionLabels.canManageUsers,
      canManageSettings: localeGb.permissionLabels?.canManageSettings?.trim() || canonicalEn.permissionLabels.canManageSettings,
      canManageApiKeys: localeGb.permissionLabels?.canManageApiKeys?.trim() || canonicalEn.permissionLabels.canManageApiKeys,
    },
  };
}

export async function loadGuidebook(lang: string): Promise<GuidebookContent> {
  const code = (lang || "en").trim().toLowerCase();
  const cached = CACHE.get(code);
  if (cached) return cached;

  const { enGuidebook } = await import("./en");
  if (code === "en") {
    CACHE.set("en", enGuidebook);
    return enGuidebook;
  }

  let mod: { default?: GuidebookContent } & Record<string, GuidebookContent>;
  switch (code) {
    case "ar":
      mod = (await import("./ar")) as unknown as { default?: GuidebookContent } & Record<string, GuidebookContent>;
      break;
    case "fa":
      mod = (await import("./fa")) as unknown as { default?: GuidebookContent } & Record<string, GuidebookContent>;
      break;
    case "fr":
      mod = (await import("./fr")) as unknown as { default?: GuidebookContent } & Record<string, GuidebookContent>;
      break;
    case "de":
      mod = (await import("./de")) as unknown as { default?: GuidebookContent } & Record<string, GuidebookContent>;
      break;
    case "nl":
      mod = (await import("./nl")) as unknown as { default?: GuidebookContent } & Record<string, GuidebookContent>;
      break;
    case "it":
      mod = (await import("./it")) as unknown as { default?: GuidebookContent } & Record<string, GuidebookContent>;
      break;
    case "es":
      mod = (await import("./es")) as unknown as { default?: GuidebookContent } & Record<string, GuidebookContent>;
      break;
    default:
      CACHE.set(code, enGuidebook);
      return enGuidebook;
  }

  const content =
    mod.default ??
    Object.values(mod).find((v): v is GuidebookContent => Boolean(v && typeof v === "object" && "roles" in v));
  const normalized = content ? normalizeGuidebookToCanonical(content, enGuidebook) : enGuidebook;
  CACHE.set(code, normalized);
  return normalized;
}

/**
 * Flatten a GuidebookContent object into gb.* translation keys so custom institutional
 * language JSON templates can translate 100% of the /help guidebook alongside UI strings.
 */
export function flattenGuidebookToKeys(gb: GuidebookContent): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of gb.roles) {
    out[`gb.role.${r.role}.summary`] = r.summary;
    r.responsibilities.forEach((item, i) => { out[`gb.role.${r.role}.resp.${i}`] = item; });
  }
  for (const w of gb.workflows) {
    out[`gb.wf.${w.id}.title`] = w.title;
    out[`gb.wf.${w.id}.approval`] = w.approvalChain;
    w.steps.forEach((item, i) => { out[`gb.wf.${w.id}.step.${i}`] = item; });
  }
  for (const p of gb.pages) {
    out[`gb.page.${p.id}.menu`] = p.menuName;
    out[`gb.page.${p.id}.summary`] = p.summary;
    if (p.approvalsAndRules) out[`gb.page.${p.id}.rules`] = p.approvalsAndRules;
    p.whatIsHere.forEach((item, i) => { out[`gb.page.${p.id}.here.${i}`] = item; });
    p.formsAndElements.forEach((item, i) => { out[`gb.page.${p.id}.form.${i}`] = item; });
  }
  for (const h of gb.howTos) {
    out[`gb.ht.${h.id}.title`] = h.title;
    h.steps.forEach((item, i) => { out[`gb.ht.${h.id}.step.${i}`] = item; });
  }
  for (const [k, v] of Object.entries(gb.permissionLabels)) {
    out[`gb.perm.${k}`] = v;
  }
  return out;
}

/**
 * Overlay any gb.* overrides from a custom or overridden language dictionary onto GuidebookContent.
 */
export function applyGuidebookOverrides(
  gb: GuidebookContent,
  overrides?: Record<string, string>,
): GuidebookContent {
  if (!overrides) return gb;
  const pick = (key: string, fallback: string) => {
    const v = overrides[key];
    return typeof v === "string" && v.trim() ? v : fallback;
  };
  return {
    roles: gb.roles.map((r) => ({
      ...r,
      summary: pick(`gb.role.${r.role}.summary`, r.summary),
      responsibilities: r.responsibilities.map((item, i) => pick(`gb.role.${r.role}.resp.${i}`, item)),
    })),
    workflows: gb.workflows.map((w) => ({
      ...w,
      title: pick(`gb.wf.${w.id}.title`, w.title),
      approvalChain: pick(`gb.wf.${w.id}.approval`, w.approvalChain),
      steps: w.steps.map((item, i) => pick(`gb.wf.${w.id}.step.${i}`, item)),
    })),
    pages: gb.pages.map((p) => ({
      ...p,
      menuName: pick(`gb.page.${p.id}.menu`, p.menuName),
      summary: pick(`gb.page.${p.id}.summary`, p.summary),
      approvalsAndRules: p.approvalsAndRules ? pick(`gb.page.${p.id}.rules`, p.approvalsAndRules) : undefined,
      whatIsHere: p.whatIsHere.map((item, i) => pick(`gb.page.${p.id}.here.${i}`, item)),
      formsAndElements: p.formsAndElements.map((item, i) => pick(`gb.page.${p.id}.form.${i}`, item)),
    })),
    howTos: gb.howTos.map((h) => ({
      ...h,
      title: pick(`gb.ht.${h.id}.title`, h.title),
      steps: h.steps.map((item, i) => pick(`gb.ht.${h.id}.step.${i}`, item)),
    })),
    permissionLabels: {
      canMutateCatalogue: pick("gb.perm.canMutateCatalogue", gb.permissionLabels.canMutateCatalogue),
      canLogCondition: pick("gb.perm.canLogCondition", gb.permissionLabels.canLogCondition),
      canManageLoans: pick("gb.perm.canManageLoans", gb.permissionLabels.canManageLoans),
      canViewValuations: pick("gb.perm.canViewValuations", gb.permissionLabels.canViewValuations),
      canViewAuditLogs: pick("gb.perm.canViewAuditLogs", gb.permissionLabels.canViewAuditLogs),
      canManageUsers: pick("gb.perm.canManageUsers", gb.permissionLabels.canManageUsers),
      canManageSettings: pick("gb.perm.canManageSettings", gb.permissionLabels.canManageSettings),
      canManageApiKeys: pick("gb.perm.canManageApiKeys", gb.permissionLabels.canManageApiKeys),
    },
  };
}
