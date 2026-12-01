"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { CheckCircle2, ExternalLink, GitCompareArrows, Search } from "lucide-react";
import PageHeader from "@/components/page-header";
import StatusBadge from "@/components/status-badge";
import { getConflicts, type Conflict, type ConflictSide } from "@/lib/api";
import { formatDate, splitHighlight } from "@/lib/format";
import { useUser } from "@/lib/user-context";

const AS_VERDICT = { resolved: "CONFLICT_RESOLVED", by_scope: "RESOLVED_BY_SCOPE", unresolved: "UNRESOLVED" } as const;

function Side({ side, wins, other }: { side: ConflictSide; wins: boolean; other: ConflictSide }) {
  const t = useTranslations("conflicts");
  const locale = useLocale();
  const isHindi = /[ऀ-ॿ]/.test(side.source_text);
  // Highlight this side's value only where it differs from the other side.
  const differs = side.value_text && side.value_text !== other.value_text;
  return (
    <div className={`flex flex-col gap-2 rounded-lg border p-4 ${wins ? "border-ok/60 bg-ok-soft/40" : "border-line bg-bg"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={`/documents?focus=${encodeURIComponent(side.doc_id)}`} className="font-mono text-sm font-medium text-fg hover:underline">
          {side.doc_id}
        </Link>
        {wins && (
          <span className="badge bg-ok-soft text-ok">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t("applies")}
          </span>
        )}
      </div>
      <p className="text-xs text-subtle">
        {[formatDate(side.effective_date, locale) ?? t("dateUnknown"), side.issuer ?? t("issuerUnknown")].join(" · ")}
      </p>
      {side.scope !== "*" && <p className="text-xs font-medium text-warn">{t("appliesTo", { scope: side.scope.replaceAll(";", ", ") })}</p>}
      <p className="text-sm leading-relaxed text-fg" lang={isHindi ? "hi" : undefined}>
        {splitHighlight(side.source_text, differs ? side.value_text : null).map((p, i) =>
          p.hit ? <mark key={i} className="mark-diff">{p.part}</mark> : <span key={i}>{p.part}</span>,
        )}
      </p>
      <Link
        href={`/documents/view?doc=${encodeURIComponent(side.doc_id)}&clause=${encodeURIComponent(side.clause_id)}`}
        className="mt-auto inline-flex items-center gap-1.5 self-start text-xs font-medium text-brand hover:underline"
      >
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        {t("viewOriginal")}
      </Link>
    </div>
  );
}

function ConflictsInner() {
  const t = useTranslations("conflicts");
  const tp = useTranslations("pages");
  const tr = useTranslations("rules");
  const tc = useTranslations("common");
  const params = useSearchParams();
  const { authHeaders, ready } = useUser();
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState("");
  const [topic, setTopic] = useState(params.get("topic") ?? "");
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!ready) return;
    getConflicts(authHeaders()).then(setConflicts).catch(() => setError(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => setTopic(params.get("topic") ?? ""), [params]);

  const topics = useMemo(() => {
    const m = new Map<string, string>();
    conflicts?.forEach((c) => c.concept_id && m.set(c.concept_id, c.topic ?? c.concept_id));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [conflicts]);

  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const shown = (conflicts ?? []).filter(
      (c) =>
        (!topic || c.concept_id === topic) &&
        (!status || c.resolution.status === status) &&
        (!needle ||
          [c.topic, c.a.doc_id, c.b.doc_id, c.a.doc_title, c.b.doc_title].some((s) => s?.toLowerCase().includes(needle))),
    );
    const m = new Map<string, Conflict[]>();
    shown.forEach((c) => m.set(c.topic ?? "—", [...(m.get(c.topic ?? "—") ?? []), c]));
    return [...m.entries()];
  }, [conflicts, search, topic, status]);

  const total = groups.reduce((n, [, cs]) => n + cs.length, 0);
  return (
    <>
      <PageHeader title={tp("conflicts.title")} description={tp("conflicts.description")} />

      <div className="card mb-6 flex flex-wrap items-end gap-4 p-4">
        <div className="min-w-[16rem] flex-1">
          <label htmlFor="conflict-search" className="label">{tc("search")}</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
            <input id="conflict-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("searchPlaceholder")} className="input pl-9" />
          </div>
        </div>
        <div>
          <label htmlFor="conflict-topic" className="label">{t("topic")}</label>
          <select id="conflict-topic" value={topic} onChange={(e) => setTopic(e.target.value)} className="input w-auto max-w-xs">
            <option value="">{t("allTopics")}</option>
            {topics.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="conflict-status" className="label">{t("status")}</label>
          <select id="conflict-status" value={status} onChange={(e) => setStatus(e.target.value)} className="input w-auto">
            <option value="">{t("allStatuses")}</option>
            {(["resolved", "by_scope", "unresolved"] as const).map((s) => <option key={s} value={s}>{t(`resolution.${s}`)}</option>)}
          </select>
        </div>
      </div>

      {error && <p role="alert" className="card mb-6 border-bad/40 bg-bad-soft p-4 text-sm text-bad">{tc("loadError")}</p>}
      {!conflicts && !error && <p className="text-sm text-subtle">{tc("loading")}</p>}
      {conflicts && (
        <p className="mb-4 text-sm text-subtle" aria-live="polite">{t("count", { count: total, topics: groups.length })}</p>
      )}
      {conflicts && total === 0 && (
        <div className="card p-10 text-center">
          <GitCompareArrows className="mx-auto mb-3 h-8 w-8 text-subtle" aria-hidden="true" />
          <p className="text-sm text-subtle">{conflicts.length === 0 ? t("empty") : t("emptyFiltered")}</p>
        </div>
      )}

      <div className="space-y-8">
        {groups.map(([label, cs], gi) => (
          <section key={label} aria-labelledby={`topic-${gi}`}>
            <h2 id={`topic-${gi}`} className="mb-3 flex items-center gap-2 text-lg font-semibold text-fg">
              {label}
              <span className="badge bg-muted text-subtle">{cs.length}</span>
            </h2>
            <div className="space-y-4">
              {cs.map((c) => (
                <article key={c.conflict_id} className="card p-4">
                  <div className="mb-3 flex flex-wrap items-center gap-3">
                    <StatusBadge status={AS_VERDICT[c.resolution.status]} />
                    <span className="text-sm text-subtle">{tr(c.resolution.rule)}</span>
                    <span className="ml-auto text-xs text-subtle">{t(`kind.${c.kind === "nli_contradiction" ? "nli" : "value"}`)}</span>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <Side side={c.a} other={c.b} wins={c.resolution.winner === c.a.clause_id} />
                    <Side side={c.b} other={c.a} wins={c.resolution.winner === c.b.clause_id} />
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

export default function ConflictsPage() {
  return (
    <Suspense>
      <ConflictsInner />
    </Suspense>
  );
}
