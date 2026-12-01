"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft, FileWarning } from "lucide-react";
import PageHeader from "@/components/page-header";
import { ApiError, getClausePage, getOriginal } from "@/lib/api";
import { useUser } from "@/lib/user-context";

type Loaded = { kind: "pdf"; url: string } | { kind: "text"; before: string; hit: string; after: string };

// Clause text was split from the file, so whitespace may differ: match word by word.
function locate(full: string, clause: string): [number, number] | null {
  const words = clause.trim().split(/\s+/).slice(0, 40).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return null;
  const m = new RegExp(words.join("\\s+")).exec(full);
  return m ? [m.index, m.index + m[0].length] : null;
}

function ViewerInner() {
  const t = useTranslations("viewer");
  const tc = useTranslations("common");
  const params = useSearchParams();
  const doc = params.get("doc") ?? "";
  const clause = params.get("clause");
  const { authHeaders, ready } = useUser();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hitRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!ready || !doc) return;
    let url: string | null = null;
    (async () => {
      try {
        const blob = await getOriginal(doc, authHeaders());
        const located = clause ? await getClausePage(clause, authHeaders()) : null;
        if (blob.type.includes("pdf")) {
          url = URL.createObjectURL(blob);
          setLoaded({ kind: "pdf", url: located?.page ? `${url}#page=${located.page}` : url });
        } else {
          const full = await blob.text();
          const at = located ? locate(full, located.text) : null;
          setLoaded(
            at
              ? { kind: "text", before: full.slice(0, at[0]), hit: full.slice(at[0], at[1]), after: full.slice(at[1]) }
              : { kind: "text", before: full, hit: "", after: "" },
          );
        }
      } catch (e: unknown) {
        setError(e instanceof ApiError && e.status === 410 ? t("unavailable") : tc("loadError"));
      }
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, doc, clause]);

  useEffect(() => {
    hitRef.current?.scrollIntoView({ block: "center" });
  }, [loaded]);

  const isHindi = loaded?.kind === "text" && /[ऀ-ॿ]/.test(loaded.before + loaded.hit);
  return (
    <>
      <PageHeader
        title={doc}
        description={clause ? t("descriptionClause") : t("description")}
        actions={
          <Link href={`/documents?focus=${encodeURIComponent(doc)}`} className="btn-secondary">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t("back")}
          </Link>
        }
      />
      {error && (
        <p role="alert" className="card flex items-center gap-2 p-5 text-sm text-subtle">
          <FileWarning className="h-5 w-5 text-warn" aria-hidden="true" />
          {error}
        </p>
      )}
      {!loaded && !error && <p className="text-sm text-subtle">{tc("loading")}</p>}
      {loaded?.kind === "pdf" && (
        <iframe src={loaded.url} title={t("frameTitle", { id: doc })} className="card h-[75vh] w-full" />
      )}
      {loaded?.kind === "text" && (
        <article className="card p-6" aria-label={t("frameTitle", { id: doc })}>
          <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-fg" lang={isHindi ? "hi" : undefined}>
            {loaded.before}
            {loaded.hit && (
              <mark ref={hitRef} className="mark-deciding" aria-label={t("matched")}>
                {loaded.hit}
              </mark>
            )}
            {loaded.after}
          </pre>
        </article>
      )}
    </>
  );
}

export default function ViewerPage() {
  return (
    <Suspense>
      <ViewerInner />
    </Suspense>
  );
}
