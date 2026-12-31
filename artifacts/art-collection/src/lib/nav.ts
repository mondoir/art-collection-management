// The sidebar's sections and which of them are open.
import type { TranslationKey } from "./i18n";

export type NavItem = { href: string; key: TranslationKey; proc?: string };
export type NavGroup = { id: string; key: TranslationKey; items: NavItem[] };

export const NAV_HOME: NavItem = { href: "/", key: "navOverview", proc: "00" };

export const NAV_GROUPS: NavGroup[] = [
  { id: "collection", key: "navGroupCollection", items: [
    { href: "/intake", key: "navIntake", proc: "WF" },
    { href: "/entry-exit", key: "navEntryExit", proc: "01" },
    { href: "/catalogue", key: "navCatalogue", proc: "02" },
    { href: "/locations", key: "navLocations", proc: "03" },
    { href: "/scan", key: "navScan", proc: "04" },
  ] },
  { id: "care", key: "navGroupCare", items: [
    { href: "/condition", key: "navCondition", proc: "05" },
    { href: "/authorities", key: "navAuthorities", proc: "06" },
  ] },
  { id: "loans", key: "navGroupLoans", items: [
    { href: "/loans", key: "navLoans", proc: "07" },
    { href: "/valuations", key: "navValuations", proc: "08" },
    { href: "/exhibitions", key: "navExhibitions", proc: "13" },
  ] },
  { id: "oversight", key: "navGroupOversight", items: [
    { href: "/audit", key: "navAudit", proc: "09" },
    { href: "/governance", key: "navGovernance", proc: "10" },
    { href: "/registers", key: "navRegisters", proc: "11" },
    { href: "/reports", key: "navReports", proc: "12" },
  ] },
  { id: "admin", key: "administration", items: [
    { href: "/publishing", key: "navPublishing" },
    { href: "/users", key: "navUsers" },
    { href: "/settings", key: "navSettings" },
    { href: "/email", key: "mailNav" },
    { href: "/migrations", key: "navMigrations" },
    { href: "/system", key: "navSystem" },
  ] },
  { id: "help", key: "navGroupHelp", items: [
    { href: "/help", key: "navHelp" },
    { href: "/whats-new", key: "navWhatsNew" },
    { href: "/legal", key: "navLegal" },
  ] },
];

export const isActive = (href: string, location: string) =>
  href === "/" ? location === "/" : location === href || location.startsWith(`${href}/`);

export const groupOf = (location: string): string | undefined =>
  NAV_GROUPS.find((group) => group.items.some((item) => isActive(item.href, location)))?.id;

const STORAGE_KEY = "nav-open-groups";

export function readOpenGroups(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id): id is string => NAV_GROUPS.some((g) => g.id === id)) : [];
  } catch {
    // Storage is blocked or holds something else: start with the sections closed.
    return [];
  }
}

export function saveOpenGroups(open: string[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(open));
  } catch {
    // The choice then lasts only for this visit.
  }
}
