import { fileURLToPath } from "node:url";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // A stray package-lock.json higher up the disk made Next.js guess the wrong workspace root.
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),
  // The proxy must not buffer the answer stream (server-sent events from /ask/stream).
  compress: false,
  async rewrites() {
    return [
      {
        source: "/api/tg/:path*",
        destination: `${process.env.TRUTHGUARD_API_URL ?? "http://localhost:8000"}/:path*`,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
