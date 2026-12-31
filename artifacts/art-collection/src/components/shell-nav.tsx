import { useEffect, useState } from "react";
import { Link } from "wouter";
import {
  ArrowLeftRight, BookOpen, ChevronDown, ClipboardCheck, Coins, Contact, FileBarChart2, Frame, Globe, Handshake,
  HardDrive, LayoutDashboard, Library, Mail, MapPin, QrCode, Scale, ScrollText, Settings, ShieldCheck, Sparkles,
  Stethoscope, Upload, Users,
} from "lucide-react";
import { canOpen } from "@/lib/access";
import { groupOf, isActive, NAV_GROUPS, NAV_HOME, readOpenGroups, saveOpenGroups, type NavItem } from "@/lib/nav";
import { useAppRuntime } from "@/lib/settings-context";
import { cn } from "@/lib/utils";

const ICONS: Record<string, typeof Globe> = {
  "/": LayoutDashboard, "/intake": ClipboardCheck, "/entry-exit": ArrowLeftRight, "/catalogue": Library,
  "/locations": MapPin, "/scan": QrCode, "/condition": Stethoscope, "/authorities": Contact, "/loans": Handshake,
  "/valuations": Coins, "/exhibitions": Frame, "/audit": ScrollText, "/governance": ShieldCheck,
  "/registers": Library, "/reports": FileBarChart2, "/publishing": Globe, "/users": Users, "/settings": Settings,
  "/email": Mail, "/migrations": Upload, "/system": HardDrive, "/help": BookOpen, "/whats-new": Sparkles,
  "/legal": Scale,
};

function NavLink({ item, location, onNavigate }: { item: NavItem; location: string; onNavigate: () => void }) {
  const { t } = useAppRuntime();
  const current = isActive(item.href, location);
  const Icon = ICONS[item.href];
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={current ? "page" : undefined}
      data-testid={`link-nav-${item.href.slice(1) || "overview"}`}
      className={cn(
        "relative flex min-h-11 items-center gap-3 rounded px-3 py-1.5 text-[13.5px] transition-colors lg:min-h-0",
        current
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
      )}
    >
      {current && <span className="absolute start-0 top-1/2 h-5 w-[2px] -translate-y-1/2 bg-sidebar-primary" />}
      <Icon className={cn("h-4 w-4 shrink-0", current && "text-sidebar-primary")} />
      <span className="flex-1">{t(item.key)}</span>
      {item.proc && <span className="font-mono text-[10px] opacity-80">{item.proc}</span>}
    </Link>
  );
}

export function ShellNav({ location, onNavigate }: { location: string; onNavigate: () => void }) {
  const { t, operator } = useAppRuntime();
  const current = groupOf(location);
  const [open, setOpen] = useState<string[]>(() => [...new Set([...readOpenGroups(), ...(current ? [current] : [])])]);

  // Arriving on a page opens its section. It stays open until the reader closes it.
  useEffect(() => {
    if (current) setOpen((ids) => (ids.includes(current) ? ids : [...ids, current]));
  }, [current]);
  useEffect(() => saveOpenGroups(open), [open]);

  return (
    <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3 pb-3">
      <NavLink item={NAV_HOME} location={location} onNavigate={onNavigate} />
      {NAV_GROUPS.map((group) => {
        const items = group.items.filter((item) => canOpen(item.href, operator));
        if (items.length === 0) return null;
        const expanded = open.includes(group.id);
        return (
          <div key={group.id}>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={`nav-group-${group.id}`}
              data-testid={`button-nav-group-${group.id}`}
              onClick={() => setOpen((ids) => (expanded ? ids.filter((id) => id !== group.id) : [...ids, group.id]))}
              className={cn(
                "flex min-h-11 w-full items-center gap-2 rounded px-3 py-1.5 text-start text-[12px] font-semibold transition-colors hover:bg-sidebar-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:min-h-8",
                group.id === current ? "text-sidebar-primary" : "text-sidebar-foreground",
              )}
            >
              <span className="flex-1">{t(group.key)}</span>
              <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none", !expanded && "-rotate-90 rtl:rotate-90")} />
            </button>
            <div id={`nav-group-${group.id}`} hidden={!expanded}>
              {items.map((item) => <NavLink key={item.href} item={item} location={location} onNavigate={onNavigate} />)}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
