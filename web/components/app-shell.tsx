"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { LogOut, PanelLeftClose, PanelLeftOpen, Search, ShieldCheck } from "lucide-react";
import { getOverview } from "@/lib/api";
import { highestLevel } from "@/lib/access";
import { useUser } from "@/lib/user-context";
import CommandPalette from "./command-palette";
import LanguageToggle from "./language-toggle";
import { Wordmark } from "./logo";
import { NAV_ITEMS } from "./nav-items";
import { ThemeToggle } from "./theme";

const ENABLE_SSO = process.env.NEXT_PUBLIC_ENABLE_SSO === "true";

function UserArea() {
  const t = useTranslations("shell");
  const ta = useTranslations("access");
  const { xUser, setXUser, me, isAdmin } = useUser();

  if (!ENABLE_SSO) {
    return (
      <label className="flex items-center gap-2 text-sm text-subtle">
        {t("demoUser")}
        <select
          value={xUser}
          onChange={(e) => setXUser(e.target.value as "employee" | "admin")}
          className="input w-auto py-1"
        >
          <option value="employee">{t("demoEmployee")}</option>
          <option value="admin">{t("demoAdmin")}</option>
        </select>
      </label>
    );
  }
  if (!me) return <span className="text-sm text-subtle">{t("signingIn")}</span>;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="hidden min-w-0 text-right sm:block">
        <p className="truncate text-sm font-medium leading-tight text-fg">{me.name}</p>
        <p className="text-xs leading-tight text-subtle">{ta(highestLevel(me.access_levels))}</p>
      </div>
      {isAdmin && (
        <span className="badge bg-accent-soft text-fg">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {t("admin")}
        </span>
      )}
      {/* Plain link, not <Link>: prefetching /logout would sign the user out. */}
      <a href="/logout" className="btn-ghost" aria-label={t("signOut")} title={t("signOut")}>
        <LogOut className="h-5 w-5" aria-hidden="true" />
      </a>
    </div>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const t = useTranslations("nav");
  const ts = useTranslations("shell");
  const { isAdmin, authHeaders, ready } = useUser();
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [counts, setCounts] = useState<{ conflicts: number; review: number | null }>({ conflicts: 0, review: null });

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("tg-sidebar") === "collapsed");
    } catch {}
    const open = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);

  useEffect(() => {
    if (path === "/login" || !ready) return;
    getOverview(authHeaders())
      .then((o) => setCounts({ conflicts: o.conflicts, review: o.review_open }))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ready, isAdmin]);

  if (path === "/login") return <>{children}</>;

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("tg-sidebar", next ? "collapsed" : "open");
    } catch {}
  }

  const narrow = collapsed;
  return (
    <div className="flex h-screen overflow-hidden">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-accent px-4 py-2 text-accent-fg focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        {ts("skipToContent")}
      </a>

      <aside
        className={`flex shrink-0 flex-col bg-nav text-nav-fg transition-[width] motion-reduce:transition-none ${
          narrow ? "w-[4.5rem]" : "w-60 max-lg:w-[4.5rem]"
        }`}
      >
        <div className="flex h-16 items-center px-4">
          <Link href="/" className="rounded-lg" aria-label="TruthGuard for EPFO">
            <span className={narrow ? "hidden" : "max-lg:hidden"}>
              <Wordmark />
            </span>
            <span className={narrow ? "" : "lg:hidden"}>
              <Wordmark compact />
            </span>
          </Link>
        </div>

        <nav aria-label={t("label")} className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
          {NAV_ITEMS.filter((n) => !n.admin || isAdmin).map(({ href, key, Icon, badge }) => {
            const active = href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
            const count = badge === "conflicts" ? counts.conflicts : badge === "review" ? counts.review : null;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                title={narrow ? t(key) : undefined}
                className={`relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors motion-reduce:transition-none ${
                  active ? "bg-nav-active text-nav-fg" : "text-nav-dim hover:bg-nav-active/60 hover:text-nav-fg"
                }`}
              >
                {active && <span className="absolute inset-y-2 left-0 w-1 rounded-r bg-accent" aria-hidden="true" />}
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className={narrow ? "sr-only" : "truncate max-lg:sr-only"}>{t(key)}</span>
                {count != null && count > 0 && (
                  <span
                    className={`ml-auto rounded-full bg-accent px-2 text-xs font-semibold text-accent-fg ${
                      narrow ? "absolute right-1 top-1 px-1.5" : "max-lg:absolute max-lg:right-1 max-lg:top-1 max-lg:px-1.5"
                    }`}
                  >
                    <span className="sr-only">{t("countLabel")} </span>
                    {count}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3 max-lg:hidden">
          <button
            type="button"
            onClick={toggleSidebar}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-nav-dim hover:bg-nav-active/60 hover:text-nav-fg"
            aria-label={narrow ? t("expand") : t("collapse")}
            aria-expanded={!narrow}
          >
            {narrow ? <PanelLeftOpen className="h-5 w-5" aria-hidden="true" /> : <PanelLeftClose className="h-5 w-5" aria-hidden="true" />}
            {!narrow && <span>{t("collapse")}</span>}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-16 flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2 lg:px-6">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg border border-line bg-bg px-3 py-2 text-left text-sm text-subtle hover:border-subtle sm:max-w-md"
            aria-label={ts("search")}
            aria-keyshortcuts="Control+K"
          >
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{ts("search")}</span>
            <kbd className="ml-auto hidden rounded border border-line px-1.5 font-mono text-xs sm:inline">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1">
            <LanguageToggle />
            <ThemeToggle />
            <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden="true" />
            <UserArea />
          </div>
        </header>

        <main id="main" tabIndex={-1} className="flex-1 overflow-y-auto focus:outline-none">
          <div className="mx-auto w-full max-w-page px-4 py-6 lg:px-8">{children}</div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
