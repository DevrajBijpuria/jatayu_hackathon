import { defineConfig } from "@playwright/test";

// Runs against the already-running production build (npm run build && npm run start),
// the API on :8000 and Keycloak; see e2e/screens.spec.ts.
export default defineConfig({
  testDir: "./e2e",
  timeout: 15 * 60_000,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.TG_WEB_URL ?? "http://localhost:3000",
    trace: "off",
  },
});
