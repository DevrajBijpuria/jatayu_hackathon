"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, ExternalLink, FileText, Search, Trash2 } from "lucide-react";
import PageHeader from "@/components/page-header";
import { deleteDocument, getCirculars, type Circular } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useUser } from "@/lib/user-context";

function DocLinks({ ids }: { ids: string[] }) {
  return (
    <>
      {ids.map((id, i) => (
        <span key={id}>
          {i > 0 && ", "}
          <Link href={`/documents?focus=${encodeURIComponent(id)}`} className="font-mono hover:underline">{id}</Link>
        </span>
      ))}
    </>
  );
}

function CircularsInner() {
  const t = useTranslations("circulars");
  const tp = useTranslations("pages");
  const ta = useTranslations("access");
  const tc = useTranslations("common");
  const locale = useLocale();
  const params = useSearchParams();
  const focus = params.get("focus");
  const { authHeaders, isAdmin, ready } = useUser();
  const [docs, setDocs] = useState<Circular[] | null>(null);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const focusRef = useRef<HTMLTableRowElement>(null);

  function reload() {
    getCirculars(authHeaders()).then(setDocs).catch(() => setError(true));
  }

  useEffect(() => {
    if (ready) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: "center" });
  }, [docs, focus]);

  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return (docs ?? []).filter((d) => !n || `${d.doc_id} ${d.title ?? ""} ${d.issuer ?? ""}`.toLowerCase().includes(n));
  }, [docs, search]);

  async function remove(d: Circular) {
    if (!window.confirm(t("deleteConfirm", { id: d.doc_id }))) return;
    setDeleting(d.doc_id);
    try {
      await deleteDocument(d.doc_id, authHeaders());
      reload();
    } finally {
      setDeleting(null);
    }
  }

  return (
    <>
      <PageHeader title={tp("circulars.title")} description={tp("circulars.description")} />

      <div className="card mb-6 p-4">
        <label htmlFor="circular-search" className="label">{tc("search")}</label>
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
          <input id="circular-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("searchPlaceholder")} className="input pl-9" />
        </div>
      </div>

      {error && <p role="alert" className="card mb-6 border-bad/40 bg-bad-soft p-4 text-sm text-bad">{tc("loadError")}</p>}
      {!docs && !error && <p className="text-sm text-subtle">{tc("loading")}</p>}
      {docs && shown.length === 0 && (
        <div className="card p-10 text-center">
          <FileText className="mx-auto mb-3 h-8 w-8 text-subtle" aria-hidden="true" />
          <p className="text-sm text-subtle">{docs.length === 0 ? t("empty") : t("emptyFiltered")}</p>
        </div>
      )}

      {shown.length > 0 && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem]">
              <caption className="sr-only">{tp("circulars.title")}</caption>
              <thead className="border-b border-line bg-muted/60">
                <tr>
                  <th scope="col" className="th">{t("col.circular")}</th>
                  <th scope="col" className="th">{t("col.date")}</th>
                  <th scope="col" className="th">{t("col.issuer")}</th>
                  <th scope="col" className="th">{t("col.language")}</th>
                  <th scope="col" className="th">{t("col.access")}</th>
                  <th scope="col" className="th">{t("col.status")}</th>
                  <th scope="col" className="th">{t("col.lineage")}</th>
                  <th scope="col" className="th"><span className="sr-only">{t("col.actions")}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((d) => {
                  const superseded = d.superseded_by.length > 0;
                  const focused = d.doc_id === focus;
                  return (
                    <tr key={d.doc_id} ref={focused ? focusRef : undefined} className={focused ? "bg-accent-soft/60" : "hover:bg-muted/40"}>
                      <td className="td">
                        <p className="font-mono font-medium text-fg">{d.doc_id}</p>
                        <p className="max-w-xs text-xs text-subtle" lang={/[ऀ-ॿ]/.test(d.title ?? "") ? "hi" : undefined}>{d.title}</p>
                        <p className="text-xs text-subtle">{t("clauses", { count: d.clause_count })}</p>
                      </td>
                      <td className="td whitespace-nowrap text-subtle">{formatDate(d.issued_date, locale) ?? <span className="text-warn">{t("noDate")}</span>}</td>
                      <td className="td text-subtle">{d.issuer ?? <span className="text-warn">{t("noIssuer")}</span>}</td>
                      <td className="td text-subtle">{t(`language.${d.language ?? "en"}`)}</td>
                      <td className="td"><span className="badge bg-brand-soft text-brand">{ta(d.access_level)}</span></td>
                      <td className="td">
                        <span className={`badge ${superseded ? "bg-muted text-subtle" : "bg-ok-soft text-ok"}`}>
                          {superseded ? t("superseded") : t("inForce")}
                        </span>
                      </td>
                      <td className="td text-xs text-subtle">
                        {superseded && <p className="flex items-center gap-1"><ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />{t("replacedBy")} <DocLinks ids={d.superseded_by} /></p>}
                        {d.supersedes.length > 0 && <p>{t("replaces")} <DocLinks ids={d.supersedes} /></p>}
                        {d.translation_of && <p>{t("translationOf")} <DocLinks ids={[d.translation_of]} /></p>}
                        {!superseded && !d.supersedes.length && !d.translation_of && "—"}
                      </td>
                      <td className="td">
                        <div className="flex items-center justify-end gap-1">
                          <Link
                            href={`/documents/view?doc=${encodeURIComponent(d.doc_id)}`}
                            className="btn-ghost"
                            aria-label={t("viewOriginalOf", { id: d.doc_id })}
                            title={t("viewOriginal")}
                          >
                            <ExternalLink className="h-4 w-4" aria-hidden="true" />
                          </Link>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => remove(d)}
                              disabled={deleting === d.doc_id}
                              className="btn-ghost hover:text-bad"
                              aria-label={t("deleteOf", { id: d.doc_id })}
                              title={t("delete")}
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

export default function CircularsPage() {
  return (
    <Suspense>
      <CircularsInner />
    </Suspense>
  );
}
