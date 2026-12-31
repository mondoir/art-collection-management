// The sidebar's sections and which of them are open.
import type { TranslationKey } from "./i18n";

export type NavItem = { href: string; key: TranslationKey; };
export type NavGroup = { id: string; key: TranslationKey; items: NavItem[] };

export const NAV_HOME: NavItem = { href: "/", key: "navOverview" };

export const NAV_GROUPS: NavGroup[] = [
  { id: "collection", key: "navGroupCollection", items: [
    { href: "/intake", key: "navIntake" },
    { href: "/entry-exit", key: "navEntryExit" },
    { href: "/catalogue", key: "navCatalogue" },
    { href: "/locations", key: "navLocations" },
    { href: "/scan", key: "navScan" },
  ] },
  { id: "care", key: "navGroupCare", items: [
    { href: "/condition", key: "navCondition" },
    { href: "/authorities", key: "navAuthorities" },
  ] },
  { id: "loans", key: "navGroupLoans", items: [
    { href: "/loans", key: "navLoans" },
    { href: "/valuations", key: "navValuations" },
    { href: "/exhibitions", key: "navExhibitions" },
  ] },
  { id: "oversight", key: "navGroupOversight", items: [
    { href: "/audit", key: "navAudit" },
    { href: "/governance", key: "navGovernance" },
    { href: "/registers", key: "navRegisters" },
    { href: "/reports", key: "navReports" },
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
