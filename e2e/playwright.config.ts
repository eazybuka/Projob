// End-to-end tests (plan §4.7–4.9). They drive the real apps on localhost, which talk to
// the Firebase project the apps are built for: production by default (decided 2026-11-13,
// while nobody uses it yet), or staging with E2E_MODE=staging. Test accounts come from
// functions/scripts/qa-accounts.cjs (e2e/.qa-accounts.json). Run: npx playwright test -c e2e
import { defineConfig, devices } from "@playwright/test";

const mode = process.env.E2E_MODE === "staging" ? "staging" : "production";
const dev = (workspace: string, port: number) => ({
  command: `npm run ${mode === "staging" ? "dev:staging" : "dev"} --workspace=${workspace} -- --port ${port} --strictPort`,
  // `port`, not `url`: a dev server may listen on 127.0.0.1 or ::1 only, and a `localhost` URL check
  // can miss it, so Playwright started a second server that answered half the requests (2026-11-17).
  port,
  reuseExistingServer: true,
  timeout: 120_000,
  cwd: "..",
});

export default defineConfig({
  testDir: "./tests",
  // *.explore.spec.ts only record page outlines while writing tests: run them with EXPLORE=<paths>.
  testIgnore: process.env.EXPLORE ? [] : [/\.explore\.spec\.ts$/],
  outputDir: "./test-results",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false, // shared production data: one journey at a time
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: { screenshot: "on", trace: "retain-on-failure", video: "retain-on-failure" },
  projects: [
    { name: "user-desktop", testMatch: /user\..*\.spec\.ts/, use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:5173" } },
    { name: "user-phone", testMatch: /user\..*\.spec\.ts/, use: { ...devices["Pixel 7"], baseURL: "http://localhost:5173" } },
    { name: "provider-desktop", testMatch: /provider\..*\.spec\.ts/, use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:5174" } },
    { name: "admin-desktop", testMatch: /admin\..*\.spec\.ts/, use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:5175" } },
  ],
  webServer: [dev("user", 5173), dev("client", 5174), dev("admin", 5175)],
});
