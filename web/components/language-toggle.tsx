"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Languages } from "lucide-react";

export default function LanguageToggle() {
  const t = useTranslations("shell");
  const locale = useLocale();
  const router = useRouter();
  const next = locale === "hi" ? "en" : "hi";

  function switchLanguage() {
    document.cookie = `NEXT_LOCALE=${next}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={switchLanguage}
      className="btn-ghost text-sm font-medium"
      aria-label={t("switchLanguage")}
      lang={next}
    >
      <Languages className="h-5 w-5" aria-hidden="true" />
      <span>{next === "hi" ? "हिन्दी" : "English"}</span>
    </button>
  );
}
