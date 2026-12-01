/**
 * Screenshots of every screen (2 viewports x light/dark x English/Hindi) into docs/screenshots/,
 * plus an axe accessibility check of every screen in each theme and language.
 *
 * Needs: production web build on :3000, API on :8000, Keycloak, and the demo users
 * (make demo-users). Signs in as the demo admin with DEMO_USER_PASSWORD from the repo's .env.
 */
import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const ROOT = path.resolve(__dirname, "..", "..");
const OUT = path.join(ROOT, "docs", "screenshots");
const ADMIN_EMAIL = "anjali.mehra@demo.truthguard.example";

function demoPassword(): string {
  const env = fs.readFileSync(path.join(ROOT, ".env"), "utf8");
  const m = /^DEMO_USER_PASSWORD=(.+)$/m.exec(env);
  if (!m) throw new Error("DEMO_USER_PASSWORD missing from .env");
  return m[1].trim();
}

const SCREENS: { name: string; path: string; ready: (p: Page) => Promise<unknown> }[] = [
  { name: "overview", path: "/", ready: (p) => p.getByRole("heading", { level: 1 }).waitFor() },
  { name: "ask", path: "/ask", ready: (p) => p.locator("#question").waitFor() },
  { name: "conflicts", path: "/conflicts", ready: (p) => p.locator("article").first().waitFor() },
  { name: "review", path: "/review", ready: (p) => p.locator("article").first().waitFor() },
  { name: "circulars", path: "/documents", ready: (p) => p.locator("tbody tr").first().waitFor() },
  {
    name: "original",
    path: `/documents/view?doc=EPFO-RO-2014&clause=${encodeURIComponent("EPFO-RO-2014#1")}`,
    ready: (p) => p.locator("mark").first().waitFor(),
  },
  { name: "connectors", path: "/connectors", ready: (p) => p.locator("article").first().waitFor() },
  { name: "users", path: "/users", ready: (p) => p.locator("tbody tr").first().waitFor() },
];

const VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
];

async function setPrefs(page: Page, locale: "en" | "hi", theme: "light" | "dark") {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: locale, url: "http://localhost:3000" }]);
  await page.addInitScript((t) => localStorage.setItem("tg-theme", t), theme);
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: /sign in|साइन इन/i }).click();
  await page.locator("#username").fill(ADMIN_EMAIL);
  await page.locator("#password").fill(demoPassword());
  await page.locator("#kc-login").click();
  await page.waitForURL((u) => u.pathname === "/");
}

async function shot(page: Page, file: string) {
  // Let fonts and the theme settle; capture the full scrollable page.
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
}

async function axe(page: Page, label: string, failures: string[]) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  for (const v of result.violations.filter((x) => x.impact === "serious" || x.impact === "critical")) {
    failures.push(`${label}: [${v.impact}] ${v.id} — ${v.help} (${v.nodes.length} element(s): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")})`);
  }
}

for (const locale of ["en", "hi"] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`screens ${locale} ${theme}`, async ({ browser }) => {
      fs.mkdirSync(OUT, { recursive: true });
      const consoleErrors: string[] = [];
      const axeFailures: string[] = [];

      for (const vp of VIEWPORTS) {
        const context = await browser.newContext({ viewport: vp, colorScheme: theme });
        const page = await context.newPage();
        page.on("console", (m) => m.type() === "error" && consoleErrors.push(`${page.url()}: ${m.text()}`));
        await setPrefs(page, locale, theme);
        const tag = `${locale}-${theme}-${vp.width}x${vp.height}`;

        // Login screen (before signing in)
        await page.goto("/login");
        await page.getByRole("button", { name: /sign in|साइन इन/i }).waitFor();
        await shot(page, `${tag}-login.png`);
        if (vp.width === 1366) await axe(page, `${tag} login`, axeFailures);

        await signIn(page);
        for (const s of SCREENS) {
          await page.goto(s.path);
          await s.ready(page);
          await page.waitForLoadState("networkidle");
          await shot(page, `${tag}-${s.name}.png`);
          if (vp.width === 1366) await axe(page, `${tag} ${s.name}`, axeFailures);
        }

        // Answer view: run the first example question and wait for the streamed result.
        await page.goto("/ask");
        await page.locator("section[aria-labelledby='examples-title'] button").first().click();
        await page.locator("#answer-title").waitFor({ state: "attached", timeout: 120_000 });
        await page.waitForLoadState("networkidle");
        await shot(page, `${tag}-answer.png`);
        if (vp.width === 1366) await axe(page, `${tag} answer`, axeFailures);

        // Command palette
        await page.keyboard.press("Control+K");
        await page.getByRole("dialog").waitFor();
        await page.keyboard.type("EPFO");
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, `${tag}-palette.png`) });
        if (vp.width === 1366) await axe(page, `${tag} palette`, axeFailures);

        await context.close();
      }

      fs.writeFileSync(path.join(OUT, `report-${locale}-${theme}.json`), JSON.stringify({ axeFailures, consoleErrors }, null, 2));
      expect(axeFailures, axeFailures.join("\n")).toEqual([]);
      expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
    });
  }
}
