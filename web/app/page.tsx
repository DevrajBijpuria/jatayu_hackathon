"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, ClipboardCheck, FileText, GitCompareArrows, History, MessageSquareText } from "lucide-react";
import PageHeader from "@/components/page-header";
import StatusBadge from "@/components/status-badge";
import { getOverview, type Overview } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useUser } from "@/lib/user-context";

function Stat({ label, value, Icon, href }: { label: string; value: number | string; Icon: typeof FileText; href?: string }) {
  const body = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block text-2xl font-semibold tabular-nums text-fg">{value}</span>
        <span className="block text-sm text-subtle">{label}</span>
      </span>
    </>
  );
  const cls = "card flex items-center gap-4 p-5";
  return href ? (
    <Link href={href} className={`${cls} transition-colors hover:border-brand/40 motion-reduce:transition-none`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export default function OverviewPage() {
  const t = useTranslations("overview");
  const tp = useTranslations("pages");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { authHeaders, ready } = useUser();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!ready) return;
    getOverview(authHeaders()).then(setData).catch(() => setError(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return (
    <>
      <PageHeader
        title={tp("overview.title")}
        description={tp("overview.description")}
        actions={
          <Link href="/ask" className="btn-primary">
            <MessageSquareText className="h-4 w-4" aria-hidden="true" />
            {t("askCta")}
          </Link>
        }
      />

      {error && <p role="alert" className="card mb-6 border-bad/40 bg-bad-soft p-4 text-sm text-bad">{tc("loadError")}</p>}

      <section aria-label={t("figures")} className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t("circulars")} value={data?.circulars ?? "–"} Icon={FileText} href="/documents" />
        <Stat label={t("conflicts")} value={data?.conflicts ?? "–"} Icon={GitCompareArrows} href="/conflicts" />
        {data?.review_open != null ? (
          <Stat label={t("review")} value={data.review_open} Icon={ClipboardCheck} href="/review" />
        ) : (
          <Stat label={t("review")} value="–" Icon={ClipboardCheck} />
        )}
        <Stat label={t("answered")} value={data?.answered_this_week ?? "–"} Icon={MessageSquareText} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5" aria-labelledby="superseded-title">
          <h2 id="superseded-title" className="text-lg font-semibold text-fg">{t("recentlySuperseded")}</h2>
          <p className="mb-4 text-sm text-subtle">{t("recentlySupersededHelp")}</p>
          {data && data.recently_superseded.length === 0 && <p className="text-sm text-subtle">{t("noSuperseded")}</p>}
          <ul className="divide-y divide-line">
            {data?.recently_superseded.map((p) => (
              <li key={`${p.old_doc}-${p.new_doc}`} className="py-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Link href={`/documents?focus=${encodeURIComponent(p.old_doc)}`} className="font-mono text-subtle line-through decoration-subtle/60 hover:underline">
                    {p.old_doc}
                  </Link>
                  <ArrowRight className="h-4 w-4 text-subtle" aria-label={t("replacedBy")} />
                  <Link href={`/documents?focus=${encodeURIComponent(p.new_doc)}`} className="font-mono font-medium text-fg hover:underline">
                    {p.new_doc}
                  </Link>
                </div>
                <p className="mt-0.5 truncate text-xs text-subtle">
                  {p.new_title}
                  {p.since && ` · ${t("since", { date: formatDate(p.since, locale) ?? "" })}`}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5" aria-labelledby="recent-title">
          <h2 id="recent-title" className="text-lg font-semibold text-fg">{t("recentQuestions")}</h2>
          <p className="mb-4 text-sm text-subtle">{t("recentQuestionsHelp")}</p>
          {data && data.recent_questions.length === 0 && (
            <div className="rounded-lg border border-dashed border-line p-6 text-center">
              <History className="mx-auto mb-2 h-6 w-6 text-subtle" aria-hidden="true" />
              <p className="text-sm text-subtle">{t("noQuestions")}</p>
            </div>
          )}
          <ul className="divide-y divide-line">
            {data?.recent_questions.map((q) => (
              <li key={q.log_id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link href={`/ask?q=${encodeURIComponent(q.question)}`} className="line-clamp-2 text-sm font-medium text-fg hover:underline">
                    {q.question}
                  </Link>
                  <p className="mt-0.5 text-xs text-subtle">{formatDateTime(q.asked_at, locale)}</p>
                </div>
                <StatusBadge status={q.status} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
