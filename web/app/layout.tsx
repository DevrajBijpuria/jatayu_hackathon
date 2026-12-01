import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, IBM_Plex_Sans_Devanagari } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { SessionProvider } from "next-auth/react";
import "./globals.css";
import AppShell from "@/components/app-shell";
import { THEME_SCRIPT } from "@/components/theme";
import { UserProvider } from "@/lib/user-context";

const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex-sans",
  display: "swap",
});
const plexDeva = IBM_Plex_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex-deva",
  display: "swap",
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TruthGuard for EPFO",
  description: "Answers from EPFO policy circulars, with every source shown and fixed rules deciding which one applies.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  return (
    <html
      lang={locale}
      className={`${plexSans.variable} ${plexDeva.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen">
        <NextIntlClientProvider locale={locale} messages={messages}>
          {/* Re-read the session every minute so 5-minute access tokens refresh in time. */}
          <SessionProvider refetchInterval={60}>
            <UserProvider>
              <AppShell>{children}</AppShell>
            </UserProvider>
          </SessionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
