"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { AlertOctagon, CheckCircle2, ClipboardCheck, GitMerge, Loader2 } from "lucide-react";
import PageHeader from "@/components/page-header";
import { bulkTopics, getReviewQueue, getTopics, resolveReviewItem, type ReviewItem, type Topic } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useUser } from "@/lib/user-context";

const REASONS = [
  "missing_date",
  "missing_issuer",
  "unresolved_conflict",
  "new_concept",
  "grounding_failed",
  "extraction_disagreement",
  "uncertain_supersedes",
  "injection_flag",
] as const;

type Field = { name: string; type: "date" | "text" | "number" };

// What an admin fills in for each kind of item.
function fieldsFor(item: ReviewItem): Field[] {
  switch (item.reason) {
    case "missing_date":
      return [{ name: "effective_date", type: "date" }];
    case "missing_issuer":
      return [{ name: "issuer", type: "text" }];
    case "grounding_failed":
    case "extraction_disagreement":
      return [{ name: "value_num", type: "number" }, { name: "value_text", type: "text" }];
    case "unresolved_conflict": {
      const missing = item.missing_fields ?? "";
      const out: Field[] = [];
      if (/date/.test(missing)) out.push({ name: "effective_date", type: "date" });
      if (/issuer/.test(missing)) out.push({ name: "issuer", type: "text" });
      if (/authority/.test(missing)) out.push({ name: "authority_rank", type: "number" });
      return out.length ? out : [{ name: "effective_date", type: "date" }];
    }
    default:
      return [];
  }
}

function ItemCard({
  item,
  selected,
  onSelect,
  onDone,
}: {
  item: ReviewItem;
  selected: boolean;
  onSelect: (v: boolean) => void;
  onDone: () => void;
}) {
  const t = useTranslations("review");
  const locale = useLocale();
  const { authHeaders } = useUser();
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fields = fieldsFor(item);

  async function save(withValues: boolean) {
    setSaving(true);
    setErr(null);
    try {
      const body = withValues ? Object.fromEntries(Object.entries(values).filter(([, v]) => v !== "")) : {};
      await resolveReviewItem(item.item_id, body, authHeaders());
      onDone();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const id = `item-${item.item_id}`;
  return (
    <article className="card p-5" aria-labelledby={`${id}-title`}>
      <div className="flex flex-wrap items-start gap-3">
        {item.reason === "new_concept" && (
          <input
            type="checkbox"
            checked={selected}
            onChange={(e) => onSelect(e.target.checked)}
            className="mt-1 h-4 w-4 accent-[rgb(var(--accent))]"
            aria-label={t("selectTopic", { topic: item.concept?.label ?? "" })}
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={`${id}-title`} className="text-base font-semibold text-fg">{t(`reasons.${item.reason}`)}</h3>
            {item.blocks_conflict && (
              <span className="badge bg-bad-soft text-bad">
                <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
                {t("blocks")}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-sm text-subtle">{t(`help.${item.reason}`)}</p>
        </div>
        {item.created_at && <span className="text-xs text-subtle">{formatDate(item.created_at, locale)}</span>}
      </div>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-[10rem_1fr]">
        {item.doc_id && (
          <>
            <dt className="text-subtle">{t("circular")}</dt>
            <dd>
              <Link href={`/documents?focus=${encodeURIComponent(item.doc_id)}`} className="font-mono font-medium text-fg hover:underline">
                {item.doc_id}
              </Link>
              {item.doc_title && <span className="ml-2 text-subtle">{item.doc_title}</span>}
            </dd>
          </>
        )}
        {item.concept && (
          <>
            <dt className="text-subtle">{t("newTopic")}</dt>
            <dd className="text-fg">
              <span className="font-medium">{item.concept.label}</span>
              <span className="ml-2 text-subtle">{t("usedBy", { count: item.concept.clauses })}</span>
            </dd>
          </>
        )}
        {item.clause_text && (
          <>
            <dt className="text-subtle">{t("clauseText")}</dt>
            <dd>
              <blockquote className="rounded-lg border-l-4 border-brand/40 bg-bg px-3 py-2 text-fg" lang={/[ऀ-ॿ]/.test(item.clause_text) ? "hi" : undefined}>
                {item.clause_text}
              </blockquote>
            </dd>
          </>
        )}
        {fields.length > 0 && (
          <>
            <dt className="text-subtle">{t("missing")}</dt>
            <dd className="text-fg">{fields.map((f) => t(`fields.${f.name}`)).join(", ")}</dd>
          </>
        )}
      </dl>

      <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
        {fields.map((f) => (
          <div key={f.name}>
            <label htmlFor={`${id}-${f.name}`} className="label">{t(`fields.${f.name}`)}</label>
            <input
              id={`${id}-${f.name}`}
              type={f.type}
              value={values[f.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              className="input w-auto"
            />
          </div>
        ))}
        {fields.length > 0 && (
          <button type="button" onClick={() => save(true)} disabled={saving || Object.values(values).every((v) => !v)} className="btn-primary">
            {saving && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {t("saveRecheck")}
          </button>
        )}
        <button type="button" onClick={() => save(false)} disabled={saving} className="btn-secondary">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          {item.reason === "new_concept" ? t("approveOne") : item.reason === "injection_flag" ? t("keepBlocked") : t("confirmAsIs")}
        </button>
        {err && <p role="alert" className="w-full text-sm text-bad">{err}</p>}
      </div>
    </article>
  );
}

export default function ReviewPage() {
  const t = useTranslations("review");
  const tp = useTranslations("pages");
  const tc = useTranslations("common");
  const { authHeaders, isAdmin, ready } = useUser();
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [tab, setTab] = useState<string>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reload() {
    getReviewQueue(authHeaders()).then(setItems).catch(() => setError(tc("loadError")));
    getTopics(authHeaders()).then(setTopics).catch(() => {});
    setSelected(new Set());
  }

  useEffect(() => {
    if (ready && isAdmin) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isAdmin]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items?.length ?? 0 };
    items?.forEach((i) => (c[i.reason] = (c[i.reason] ?? 0) + 1));
    return c;
  }, [items]);

  if (ready && !isAdmin) return <p className="card p-6 text-sm text-subtle">{tc("adminOnly")}</p>;

  const tabs = ["all", ...REASONS.filter((r) => counts[r])];
  const shown = (items ?? []).filter((i) => tab === "all" || i.reason === tab);
  const selectedIds = [...selected];
  const newTopicIds = new Set(selectedIds);

  async function bulk(action: "approve" | "merge") {
    setBusy(true);
    setError(null);
    try {
      await bulkTopics({ action, concept_ids: selectedIds, target: action === "merge" ? target : undefined }, authHeaders());
      reload();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={tp("review.title")} description={tp("review.description")} />

      <div role="tablist" aria-label={t("tabsLabel")} className="mb-6 flex flex-wrap gap-2">
        {tabs.map((r) => (
          <button
            key={r}
            role="tab"
            type="button"
            aria-selected={tab === r}
            onClick={() => setTab(r)}
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors motion-reduce:transition-none ${
              tab === r ? "border-brand bg-brand text-brand-fg" : "border-line bg-surface text-fg hover:bg-muted"
            }`}
          >
            {r === "all" ? t("all") : t(`reasons.${r}`)}
            <span className={`rounded-full px-1.5 text-xs ${tab === r ? "bg-surface/20" : "bg-muted text-subtle"}`}>{counts[r] ?? 0}</span>
          </button>
        ))}
      </div>

      {selected.size > 0 && (
        <div className="card sticky top-0 z-10 mb-4 flex flex-wrap items-end gap-3 border-accent p-4 shadow-md" role="region" aria-label={t("bulkLabel")}>
          <p className="text-sm font-medium text-fg">{t("selected", { count: selected.size })}</p>
          <button type="button" onClick={() => bulk("approve")} disabled={busy} className="btn-secondary">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {t("approveSelected")}
          </button>
          <div>
            <label htmlFor="merge-target" className="label">{t("mergeInto")}</label>
            <select id="merge-target" value={target} onChange={(e) => setTarget(e.target.value)} className="input w-auto max-w-xs">
              <option value="">{t("chooseTopic")}</option>
              {topics.filter((tp) => !newTopicIds.has(tp.concept_id)).map((tp) => (
                <option key={tp.concept_id} value={tp.concept_id}>{tp.label}</option>
              ))}
            </select>
          </div>
          <button type="button" onClick={() => bulk("merge")} disabled={busy || !target} className="btn-primary">
            <GitMerge className="h-4 w-4" aria-hidden="true" />
            {t("merge")}
          </button>
        </div>
      )}

      {error && <p role="alert" className="card mb-4 border-bad/40 bg-bad-soft p-4 text-sm text-bad">{error}</p>}
      {!items && !error && <p className="text-sm text-subtle">{tc("loading")}</p>}
      {items && shown.length === 0 && (
        <div className="card p-10 text-center">
          <ClipboardCheck className="mx-auto mb-3 h-8 w-8 text-ok" aria-hidden="true" />
          <p className="text-sm text-subtle">{t("empty")}</p>
        </div>
      )}

      <div role="tabpanel" aria-label={tab === "all" ? t("all") : t(`reasons.${tab}`)} className="space-y-4">
        {shown.map((item) => (
          <ItemCard
            key={item.item_id}
            item={item}
            selected={!!item.concept && selected.has(item.concept.concept_id)}
            onSelect={(v) =>
              setSelected((s) => {
                const n = new Set(s);
                if (item.concept) (v ? n.add(item.concept.concept_id) : n.delete(item.concept.concept_id));
                return n;
              })
            }
            onDone={reload}
          />
        ))}
      </div>
    </>
  );
}
