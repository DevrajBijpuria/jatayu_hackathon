"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Cloud, FileUp, FolderOpen, Loader2, Mail, RefreshCw, UploadCloud, X } from "lucide-react";
import PageHeader from "@/components/page-header";
import {
  getConnectors,
  ingestFiles,
  syncConnector,
  type ConnectorCard,
  type IngestFileSummary,
} from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useUser } from "@/lib/user-context";

const ICONS = { sharepoint: Cloud, email: Mail, folder: FolderOpen } as const;
const LEVELS = ["all", "compliance", "board"] as const;

function Summary({ files }: { files: IngestFileSummary[] }) {
  const t = useTranslations("connectors");
  if (!files.length) return <p className="text-sm text-subtle">{t("nothingNew")}</p>;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line" aria-live="polite">
      {files.map((f) => (
        <li key={f.doc_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
          <span className="min-w-0">
            <span className="font-mono font-medium text-fg">{f.doc_id}</span>
            {f.title && <span className="ml-2 text-subtle">{f.title}</span>}
          </span>
          <span className="text-subtle">
            {t("result", { clauses: f.clauses, conflicts: f.conflicts, review: f.needs_review })}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SourceCard({ card, onSynced }: { card: ConnectorCard; onSynced: () => void }) {
  const t = useTranslations("connectors");
  const locale = useLocale();
  const { authHeaders } = useUser();
  const [syncing, setSyncing] = useState(false);
  const [files, setFiles] = useState<IngestFileSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const Icon = ICONS[card.connector];
  const state = !card.enabled ? "off" : card.connected ? "connected" : "notConnected";

  async function sync() {
    setSyncing(true);
    setError(null);
    try {
      setFiles((await syncConnector(card.connector, authHeaders())).files);
      onSynced();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("syncFailed"));
    } finally {
      setSyncing(false);
    }
  }

  const failed = card.last_status && card.last_status !== "ok";
  return (
    <article className="card flex flex-col gap-4 p-5" aria-labelledby={`src-${card.connector}`}>
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 id={`src-${card.connector}`} className="text-base font-semibold text-fg">{t(`${card.connector}.name`)}</h2>
          <span
            className={`badge ml-auto ${
              state === "connected" ? (failed ? "bg-bad-soft text-bad" : "bg-ok-soft text-ok") : "bg-muted text-subtle"
            }`}
          >
            {state === "connected" && failed ? t("status.error") : t(`status.${state}`)}
          </span>
        </div>
        <p className="mt-2 text-sm text-subtle">{t(`${card.connector}.description`)}</p>
      </div>

      {state === "connected" ? (
        <>
          <p className="text-sm text-subtle">
            {card.last_run_at ? t("lastSync", { when: formatDateTime(card.last_run_at, locale) ?? "" }) : t("neverSynced")}
            {card.location && <span className="block font-mono text-xs">{card.location}</span>}
          </p>
          {failed && <p className="text-sm text-bad">{t("lastError", { detail: card.last_status ?? "" })}</p>}
          <button type="button" onClick={sync} disabled={syncing} className="btn-primary self-start">
            {syncing ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
            {syncing ? t("syncing") : t("syncNow")}
          </button>
        </>
      ) : (
        <div className="rounded-lg bg-bg p-4">
          <p className="mb-2 text-sm font-medium text-fg">{t(state === "off" ? "switchOnTitle" : "setupTitle")}</p>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-subtle [overflow-wrap:anywhere]">
            {(t.raw(state === "off" ? "switchOnSteps" : `${card.connector}.setup`) as string[]).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {files && <Summary files={files} />}
    </article>
  );
}

function Upload() {
  const t = useTranslations("connectors");
  const ta = useTranslations("access");
  const { authHeaders } = useUser();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [level, setLevel] = useState<(typeof LEVELS)[number]>("all");
  const [force, setForce] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<IngestFileSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  function add(list: FileList | null) {
    const ok = Array.from(list ?? []).filter((f) => /\.(pdf|docx|txt|eml)$/i.test(f.name));
    setFiles((prev) => [...prev, ...ok.filter((f) => !prev.some((p) => p.name === f.name))]);
  }

  async function submit() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult((await ingestFiles(files, level, force, authHeaders())).files);
      setFiles([]);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t("uploadFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card p-5" aria-labelledby="upload-title">
      <h2 id="upload-title" className="text-lg font-semibold text-fg">{t("upload.title")}</h2>
      <p className="mb-4 text-sm text-subtle">{t("upload.description")}</p>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          add(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-8 text-center transition-colors motion-reduce:transition-none ${
          dragging ? "border-accent bg-accent-soft" : "border-line bg-bg"
        }`}
      >
        <UploadCloud className="h-8 w-8 text-subtle" aria-hidden="true" />
        <p className="text-sm text-fg">{t("upload.drop")}</p>
        <button type="button" onClick={() => inputRef.current?.click()} className="btn-secondary">
          <FileUp className="h-4 w-4" aria-hidden="true" />
          {t("upload.choose")}
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.eml"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
        <p className="text-xs text-subtle">{t("upload.formats")}</p>
      </div>

      {files.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
          {files.map((f) => (
            <li key={f.name} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
              <span className="truncate text-fg">{f.name}</span>
              <button
                type="button"
                onClick={() => setFiles((prev) => prev.filter((p) => p !== f))}
                className="btn-ghost"
                aria-label={t("upload.remove", { name: f.name })}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <fieldset className="mt-5">
        <legend className="label">{t("upload.access")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {LEVELS.map((l) => (
            <label
              key={l}
              className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 ${level === l ? "border-accent bg-accent-soft" : "border-line"}`}
            >
              <input type="radio" name="access" checked={level === l} onChange={() => setLevel(l)} className="mt-1 accent-[rgb(var(--accent))]" />
              <span>
                <span className="block text-sm font-medium text-fg">{ta(l)}</span>
                <span className="block text-xs text-subtle">{t(`upload.who.${l}`)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-5 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm text-fg">
          <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--accent))]" />
          {t("upload.replace")}
        </label>
        <button type="button" onClick={submit} disabled={busy || !files.length} className="btn-primary ml-auto">
          {busy && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {busy ? t("upload.submitting") : t("upload.submit", { count: files.length })}
        </button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}
      {result && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold text-fg">{t("upload.resultTitle")}</h3>
          <Summary files={result} />
        </div>
      )}
    </section>
  );
}

export default function ConnectorsPage() {
  const tp = useTranslations("pages");
  const tc = useTranslations("common");
  const { authHeaders, isAdmin, ready } = useUser();
  const [cards, setCards] = useState<ConnectorCard[] | null>(null);
  const [error, setError] = useState(false);

  function reload() {
    getConnectors(authHeaders()).then(setCards).catch(() => setError(true));
  }

  useEffect(() => {
    if (ready && isAdmin) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isAdmin]);

  if (ready && !isAdmin) return <p className="card p-6 text-sm text-subtle">{tc("adminOnly")}</p>;

  return (
    <>
      <PageHeader title={tp("connectors.title")} description={tp("connectors.description")} />
      {error && <p role="alert" className="card mb-6 border-bad/40 bg-bad-soft p-4 text-sm text-bad">{tc("loadError")}</p>}
      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {cards?.map((c) => <SourceCard key={c.connector} card={c} onSynced={reload} />)}
      </div>
      <Upload />
    </>
  );
}
