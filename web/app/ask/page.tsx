"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleDashed,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  MinusCircle,
  PenLine,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import PageHeader from "@/components/page-header";
import StatusBadge from "@/components/status-badge";
import { askStream, type AskResponse, type Source, type Step, type StepEvent } from "@/lib/api";
import { formatDate, splitHighlight } from "@/lib/format";
import { useUser } from "@/lib/user-context";

const STEPS: { step: Step; Icon: typeof Search }[] = [
  { step: "retrieve", Icon: Search },
  { step: "synthesize", Icon: PenLine },
  { step: "critic", Icon: ShieldAlert },
  { step: "resolve", Icon: Scale },
];

// One example per outcome the product can reach, answerable from the seed corpus.
const EXAMPLES = [
  { key: "conflict", asOf: "" },
  { key: "scope", asOf: "" },
  { key: "asOf", asOf: "2012-01-01" },
  { key: "unresolved", asOf: "" },
] as const;

type StepState = { state: "pending" | "running" | "done" | "skipped"; summary?: Record<string, number | string> };
const fresh = (): Record<Step, StepState> => ({
  retrieve: { state: "pending" }, synthesize: { state: "pending" }, critic: { state: "pending" }, resolve: { state: "pending" },
});

function StepTrace({ steps }: { steps: Record<Step, StepState> }) {
  const t = useTranslations("ask");
  return (
    <section className="card p-5" aria-labelledby="trace-title">
      <h2 id="trace-title" className="mb-4 text-sm font-semibold uppercase tracking-wide text-subtle">{t("traceTitle")}</h2>
      <ol className="grid gap-3 md:grid-cols-4" aria-live="polite">
        {STEPS.map(({ step, Icon }, i) => {
          const s = steps[step];
          const tone =
            s.state === "done" ? "border-ok/50 bg-ok-soft" :
            s.state === "running" ? "border-accent bg-accent-soft" :
            "border-line bg-bg";
          return (
            <li key={step} className={`relative rounded-lg border p-3 transition-colors duration-300 motion-reduce:transition-none ${tone}`}>
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-surface text-brand">
                  {s.state === "done" ? <Check className="h-4 w-4 text-ok" aria-hidden="true" /> :
                   s.state === "running" ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> :
                   s.state === "skipped" ? <MinusCircle className="h-4 w-4 text-subtle" aria-hidden="true" /> :
                   <Icon className="h-4 w-4 text-subtle" aria-hidden="true" />}
                </span>
                <span className="text-sm font-semibold text-fg">
                  <span className="sr-only">{i + 1}. </span>{t(`steps.${step}.title`)}
                </span>
              </div>
              <p className="mt-2 text-xs text-subtle">
                <span className="sr-only">{t(`stepState.${s.state}`)}: </span>
                {s.state === "done" && s.summary
                  ? t(`steps.${step}.done`, s.summary as Record<string, number>)
                  : s.state === "skipped" ? t("stepState.skipped") : t(`steps.${step}.description`)}
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function SourceCard({ src }: { src: Source }) {
  const t = useTranslations("answer");
  const locale = useLocale();
  const applies = src.role === "applies";
  const superseded = src.role === "superseded";
  const isHindi = /[ऀ-ॿ]/.test(src.source_text);
  return (
    <article
      className={`card flex flex-col gap-3 p-4 ${applies ? "border-ok/60 ring-1 ring-ok/30" : ""} ${superseded ? "bg-muted/60" : ""}`}
      aria-label={`${src.doc_id} — ${t(`role.${src.role}`)}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`badge ${applies ? "bg-ok-soft text-ok" : superseded ? "bg-muted text-subtle" : "bg-brand-soft text-brand"}`}>
          {t(`role.${src.role}`)}
        </span>
        <span className="text-xs text-subtle">
          {src.effective_date ? t("effective", { date: formatDate(src.effective_date, locale) ?? "" }) : t("dateUnknown")}
        </span>
      </div>
      <div>
        <p className="font-mono text-sm font-medium text-fg">{src.doc_id}</p>
        {src.doc_title && <p className="text-xs text-subtle">{src.doc_title}</p>}
        {src.scope && src.scope !== "*" && (
          <p className="mt-1 text-xs text-warn">{t("appliesTo", { scope: src.scope.replaceAll(";", ", ") })}</p>
        )}
      </div>
      <p className={`text-sm leading-relaxed ${superseded ? "text-subtle" : "text-fg"}`} lang={isHindi ? "hi" : undefined}>
        {splitHighlight(src.source_text, src.value_text).map((p, i) =>
          p.hit ? <mark key={i} className={superseded ? "mark-diff" : "mark-deciding"}>{p.part}</mark> : <span key={i}>{p.part}</span>,
        )}
      </p>
      {isHindi && src.text_en && (
        <p className="border-t border-line pt-2 text-xs text-subtle">
          <span className="font-semibold">{t("translation")}: </span>{src.text_en}
        </p>
      )}
      <Link
        href={`/documents/view?doc=${encodeURIComponent(src.doc_id)}&clause=${encodeURIComponent(src.clause_id)}`}
        className="mt-auto inline-flex items-center gap-1.5 self-start text-sm font-medium text-brand hover:underline"
      >
        <ExternalLink className="h-4 w-4" aria-hidden="true" />
        {t("viewOriginal")}
      </Link>
    </article>
  );
}

function AnswerView({ result, question }: { result: AskResponse; question: string }) {
  const t = useTranslations("answer");
  const tr = useTranslations("rules");
  const locale = useLocale();
  const { verdict, shown_sources: sources, lineage, trace } = result;
  const rule = verdict.status === "RESOLVED_BY_SCOPE" ? "scope" : verdict.decisions.at(-1)?.rule ?? "single";
  const restricted = (trace.findings ?? []).some((f) => f.detail === "restricted source conflicts");

  function exportTrail() {
    const blob = new Blob([JSON.stringify({ question, verdict, sources, lineage, trace }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `truthguard-audit-${new Date().toISOString().slice(0, 19).replaceAll(":", "")}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-6">
      <section className="card p-6" aria-labelledby="answer-title">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 id="answer-title" className="sr-only">{t("title")}</h2>
          <StatusBadge status={verdict.status} large />
        </div>
        <p className="text-lg leading-relaxed text-fg">{verdict.answer_text}</p>
        <div className="mt-4 rounded-lg border border-line bg-bg p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-subtle">{t("decidingRule")}</p>
          <p className="mt-1 text-sm text-fg">{tr(rule)}</p>
          {verdict.decisions.length > 0 && (
            <details className="mt-2 text-xs text-subtle">
              <summary className="cursor-pointer">{t("technical")}</summary>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {verdict.decisions.map((d, i) => <li key={i} className="break-words">{d.explanation}</li>)}
              </ul>
            </details>
          )}
        </div>
        {restricted && (
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-warn-soft p-3 text-sm text-warn">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {t("restricted")}
          </p>
        )}
      </section>

      {sources.length > 0 && (
        <section aria-labelledby="sources-title">
          <h2 id="sources-title" className="mb-3 text-lg font-semibold text-fg">{t("sources", { count: sources.length })}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {sources.map((s) => <SourceCard key={s.clause_id} src={s} />)}
          </div>
        </section>
      )}

      {lineage.length > 0 && (
        <section className="card p-5" aria-labelledby="lineage-title">
          <h2 id="lineage-title" className="text-lg font-semibold text-fg">{t("lineageTitle")}</h2>
          <p className="mb-4 text-sm text-subtle">{t("lineageHelp")}</p>
          <ol className="flex flex-wrap items-stretch gap-2">
            {lineage.map((e, i) => (
              <li key={e.doc_id} className="flex items-center gap-2">
                <div
                  className={`min-w-[9rem] rounded-lg border p-3 ${
                    e.status === "in_force" ? "border-accent bg-accent-soft ring-1 ring-accent/50" :
                    e.status === "superseded" ? "border-line bg-muted text-subtle" : "border-line bg-surface"
                  }`}
                >
                  <p className="text-xs text-subtle">{formatDate(e.date, locale) ?? t("dateUnknown")}</p>
                  <p className={`font-mono text-sm ${e.status === "superseded" ? "line-through decoration-subtle/60" : "font-medium text-fg"}`}>{e.doc_id}</p>
                  {e.value_text && <p className="text-sm">{e.value_text}</p>}
                  <p className="mt-1 text-xs font-semibold">{t(`lineage.${e.status}`)}</p>
                </div>
                {i < lineage.length - 1 && <ArrowRight className="h-4 w-4 shrink-0 text-subtle" aria-hidden="true" />}
              </li>
            ))}
          </ol>
        </section>
      )}

      <details className="card group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-5">
          <span>
            <span className="block text-lg font-semibold text-fg">{t("audit")}</span>
            <span className="block text-sm text-subtle">{t("auditHelp")}</span>
          </span>
          <ChevronDown className="h-5 w-5 shrink-0 text-subtle transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <div className="space-y-4 border-t border-line p-5 text-sm">
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[12rem_1fr]">
            <dt className="font-medium text-subtle">{t("trail.question")}</dt>
            <dd className="text-fg">{trace.question}</dd>
            <dt className="font-medium text-subtle">{t("trail.rewrites")}</dt>
            <dd className="text-fg">{(trace.rewrites ?? []).join(" · ") || "—"}</dd>
            <dt className="font-medium text-subtle">{t("trail.passages")}</dt>
            <dd className="break-words font-mono text-xs text-fg">{trace.retrieval?.candidates.map((c) => c.clause.clause_id).join(", ") || "—"}</dd>
            <dt className="font-medium text-subtle">{t("trail.versions")}</dt>
            <dd className="break-words font-mono text-xs text-fg">{trace.retrieval?.family.map((c) => c.clause.clause_id).join(", ") || "—"}</dd>
            <dt className="font-medium text-subtle">{t("trail.claims")}</dt>
            <dd className="text-fg">
              {trace.draft?.claims.length ? (
                <ul className="list-disc space-y-1 pl-5">{trace.draft.claims.map((c) => <li key={c.claim_id}>{c.text}</li>)}</ul>
              ) : "—"}
            </dd>
            <dt className="font-medium text-subtle">{t("trail.findings")}</dt>
            <dd className="text-fg">
              {trace.findings?.length ? (
                <ul className="list-disc space-y-1 pl-5">{trace.findings.map((f, i) => <li key={i}><span className="font-semibold">{t(`finding.${f.type}`)}</span> — {f.detail}</li>)}</ul>
              ) : t("trail.noFindings")}
            </dd>
          </dl>
          <button type="button" onClick={exportTrail} className="btn-secondary">
            <Download className="h-4 w-4" aria-hidden="true" />
            {t("export")}
          </button>
        </div>
      </details>
    </div>
  );
}

function AskInner() {
  const t = useTranslations("ask");
  const tp = useTranslations("pages");
  const params = useSearchParams();
  const { authHeaders } = useUser();
  const [question, setQuestion] = useState(params.get("q") ?? "");
  const [asOf, setAsOf] = useState("");
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState(fresh);
  const [result, setResult] = useState<AskResponse | null>(null);
  const [asked, setAsked] = useState("");
  const [error, setError] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = params.get("q");
    if (q) setQuestion(q);
  }, [params]);

  async function run(q = question, date = asOf) {
    if (!q.trim() || running) return;
    setRunning(true);
    setError(null);
    setResult(null);
    setSteps(fresh());
    setAsked(q.trim());
    try {
      const res = await askStream(q.trim(), date || null, authHeaders(), (e: StepEvent) =>
        setSteps((prev) => ({ ...prev, [e.step]: { state: e.state, summary: e.summary } })),
      );
      setResult(res);
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("failed"));
    } finally {
      setRunning(false);
    }
  }

  function pickExample(key: (typeof EXAMPLES)[number]["key"], date: string) {
    const q = t(`examples.${key}.question`);
    setQuestion(q);
    setAsOf(date);
    run(q, date);
  }

  const started = running || result || error;
  return (
    <>
      <PageHeader title={tp("ask.title")} description={tp("ask.description")} />

      <form
        className="card space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <div>
          <label htmlFor="question" className="label">{t("label")}</label>
          <textarea
            id="question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t("placeholder")}
            rows={3}
            className="input resize-y text-base"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) run();
            }}
            aria-describedby="question-hint"
          />
          <p id="question-hint" className="mt-1 text-xs text-subtle">{t("hint")}</p>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[14rem]">
            <label htmlFor="as-of" className="label">{t("asOf")}</label>
            <input id="as-of" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="input w-auto" />
          </div>
          <button type="submit" disabled={running || !question.trim()} className="btn-primary ml-auto px-6">
            {running ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
            {running ? t("submitting") : t("submit")}
          </button>
        </div>
      </form>

      <section className="mt-6" aria-labelledby="examples-title">
        <h2 id="examples-title" className="mb-3 text-sm font-semibold uppercase tracking-wide text-subtle">{t("examplesTitle")}</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {EXAMPLES.map(({ key, asOf: date }) => (
            <button
              key={key}
              type="button"
              disabled={running}
              onClick={() => pickExample(key, date)}
              className="card flex flex-col items-start gap-2 p-4 text-left transition-colors hover:border-brand/50 disabled:opacity-60 motion-reduce:transition-none"
            >
              <span className="badge bg-brand-soft text-brand">{t(`examples.${key}.kind`)}</span>
              <span className="text-sm text-fg">{t(`examples.${key}.question`)}</span>
              {date && <span className="text-xs text-subtle">{t("examples.asOfNote", { date })}</span>}
            </button>
          ))}
        </div>
      </section>

      {started && (
        <div className="mt-6 space-y-6">
          <StepTrace steps={steps} />
          {error && (
            <p role="alert" className="card flex items-center gap-2 border-bad/40 bg-bad-soft p-4 text-sm text-bad">
              <CircleDashed className="h-4 w-4" aria-hidden="true" />{error}
            </p>
          )}
          <div ref={resultRef} tabIndex={-1} className="focus:outline-none">
            {result && <AnswerView result={result} question={asked} />}
          </div>
        </div>
      )}
    </>
  );
}

export default function AskPage() {
  return (
    <Suspense>
      <AskInner />
    </Suspense>
  );
}
