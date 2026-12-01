"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { FileText, Hash, History, LayoutGrid, Search } from "lucide-react";
import { getCirculars, getOverview, getTopics, type Circular, type Overview, type Topic } from "@/lib/api";
import { useUser } from "@/lib/user-context";
import { NAV_ITEMS } from "./nav-items";

type Item = { id: string; group: "pages" | "circulars" | "topics" | "questions"; label: string; hint?: string; href: string };

const GROUP_ICON = { pages: LayoutGrid, circulars: FileText, topics: Hash, questions: History } as const;

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("palette");
  const tn = useTranslations("nav");
  const router = useRouter();
  const { authHeaders, isAdmin } = useUser();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [data, setData] = useState<{ circulars: Circular[]; topics: Topic[]; overview: Overview | null }>({
    circulars: [], topics: [], overview: null,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    returnFocus.current = document.activeElement as HTMLElement;
    setQuery("");
    setActive(0);
    inputRef.current?.focus();
    Promise.all([getCirculars(authHeaders()), getTopics(authHeaders()), getOverview(authHeaders())])
      .then(([circulars, topics, overview]) => setData({ circulars, topics, overview }))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const all: Item[] = [
      ...NAV_ITEMS.filter((n) => !n.admin || isAdmin).map((n) => ({
        id: `p-${n.href}`, group: "pages" as const, label: tn(n.key), href: n.href,
      })),
      ...data.circulars.map((c) => ({
        id: `c-${c.doc_id}`, group: "circulars" as const, label: c.doc_id, hint: c.title ?? undefined,
        href: `/documents?focus=${encodeURIComponent(c.doc_id)}`,
      })),
      ...data.topics.map((tp) => ({
        id: `t-${tp.concept_id}`, group: "topics" as const, label: tp.label,
        href: `/conflicts?topic=${encodeURIComponent(tp.concept_id)}`,
      })),
      ...(data.overview?.recent_questions ?? []).map((q) => ({
        id: `q-${q.log_id}`, group: "questions" as const, label: q.question,
        href: `/ask?q=${encodeURIComponent(q.question)}`,
      })),
    ];
    const needle = query.trim().toLowerCase();
    const matched = needle
      ? all.filter((i) => `${i.label} ${i.hint ?? ""}`.toLowerCase().includes(needle))
      : all;
    // At most six per group keeps the list scannable.
    const perGroup: Record<string, number> = {};
    return matched.filter((i) => (perGroup[i.group] = (perGroup[i.group] ?? 0) + 1) <= 6);
  }, [data, query, isAdmin, tn]);

  if (!open) return null;

  function close() {
    onClose();
    returnFocus.current?.focus();
  }

  function choose(item: Item) {
    close();
    router.push(item.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && items[active]) {
      e.preventDefault();
      choose(items[active]);
    } else if (e.key === "Tab") {
      e.preventDefault(); // keep focus inside the dialog
    }
  }

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-nav/50 px-4 pt-[12vh]" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("title")}
        className="card w-full max-w-xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="h-5 w-5 shrink-0 text-subtle" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            placeholder={t("placeholder")}
            aria-label={t("placeholder")}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `palette-${items[active].id}` : undefined}
            className="h-14 w-full bg-transparent text-base text-fg placeholder:text-subtle focus:outline-none"
          />
          <kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-xs text-subtle">Esc</kbd>
        </div>
        <ul id="palette-list" role="listbox" aria-label={t("title")} className="max-h-[60vh] overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-subtle">{t("noResults")}</li>}
          {items.map((item, i) => {
            const Icon = GROUP_ICON[item.group];
            const header = item.group !== lastGroup;
            lastGroup = item.group;
            return (
              <li key={item.id} role="presentation">
                {header && (
                  <p className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-subtle" aria-hidden="true">
                    {t(item.group)}
                  </p>
                )}
                <div
                  id={`palette-${item.id}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(item)}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm ${
                    i === active ? "bg-brand-soft text-fg" : "text-fg"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 text-subtle" aria-hidden="true" />
                  <span className={`truncate ${item.group === "circulars" ? "font-mono" : ""}`}>{item.label}</span>
                  {item.hint && <span className="truncate text-xs text-subtle">{item.hint}</span>}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="border-t border-line px-4 py-2 text-xs text-subtle">{t("hint")}</p>
      </div>
    </div>
  );
}
