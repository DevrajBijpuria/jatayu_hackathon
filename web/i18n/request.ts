import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";

export const LOCALES = ["en", "hi"] as const;
export type Locale = (typeof LOCALES)[number];

// The language toggle stores the choice in this cookie; no locale prefix in URLs.
export default getRequestConfig(async () => {
  const locale: Locale = (await cookies()).get("NEXT_LOCALE")?.value === "hi" ? "hi" : "en";
  return { locale, messages: (await import(`../messages/${locale}.json`)).default };
});
