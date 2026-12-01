"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { signIn, signOut, useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { LogIn, ShieldCheck } from "lucide-react";
import LanguageToggle from "@/components/language-toggle";
import { LogoMark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme";

function safePath(p: string | null): string {
  return p && p.startsWith("/") && !p.startsWith("//") ? p : "/";
}

function LoginCard() {
  const t = useTranslations("login");
  const params = useSearchParams();
  const { status } = useSession();
  const reason = params.get("reason");
  const notice = params.get("error") ? t("failed") : reason === "signedout" ? t("signedOut") : reason ? t("expired") : null;

  // Arriving here after sign-out or an ended session: drop the local session cookie too.
  useEffect(() => {
    if (reason && status === "authenticated") signOut({ redirect: false });
  }, [reason, status]);

  return (
    <main className="flex min-h-screen flex-col bg-bg">
      <div className="flex justify-end gap-1 p-4">
        <LanguageToggle />
        <ThemeToggle />
      </div>
      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-md">
          <div className="rounded-t-2xl bg-nav px-8 py-8 text-nav-fg">
            <LogoMark className="h-12 w-12" />
            <h1 className="mt-4 text-2xl font-semibold tracking-tight">TruthGuard</h1>
            <p className="text-sm text-nav-dim">{t("productLine")}</p>
          </div>
          <div className="card space-y-5 rounded-t-none border-t-0 px-8 py-7">
            <div>
              <h2 className="text-lg font-semibold text-fg">{t("title")}</h2>
              <p className="mt-1 text-sm text-subtle">{t("intro")}</p>
            </div>
            {notice && <p role="status" className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-fg">{notice}</p>}
            <button
              type="button"
              onClick={() => signIn("keycloak", { callbackUrl: safePath(params.get("callbackUrl")) })}
              disabled={status === "loading"}
              className="btn-primary w-full py-3 text-base"
            >
              <LogIn className="h-5 w-5" aria-hidden="true" />
              {t("signIn")}
            </button>
            <p className="flex items-start gap-2 text-xs text-subtle">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {t("passwordNote")}
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginCard />
    </Suspense>
  );
}
