import { test, expect, type Browser } from "@playwright/test";
import { writeFileSync, mkdirSync } from "fs";
import { signIn } from "./accounts";

// J-18 (crawl): signed in as each role, start at the dashboard and follow every link inside the
// app, breadth first, like a curious user. Every page must load without an uncaught error, a
// console error, a "page not found" screen or a blank page. Findings for each app go to
// e2e/test-results/crawl-<app>.json. Signing out is skipped so the crawl stays signed in.
const NOISE = [
  /App Check is off/, // no reCAPTCHA key in local dev
  /Service worker registration failed|unsupported MIME type/, // the dev server has no sw.js
  /Download the React DevTools/,
];
const SKIP = [/sign-out|logout|sign-in|sign-up|forgot-password|\/auth\//i, /^mailto:|^tel:/, /\.(pdf|png|jpe?g)$/i];

interface Finding { path: string; problem: string; detail: string; from?: string }

async function crawl(browser: Browser, app: "user" | "provider" | "admin", baseURL: string, uid: string, maxPages = 70) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  // The admin app signs in at /auth/login and its home is "/".
  await signIn(page, uid, { user: "/sign-in", provider: "/", admin: "/auth/login" }[app]);
  // Wait for the signed-in home before crawling: navigating mid sign-in aborts it. (The provider
  // app signs in at "/", so "not on a login page" isn't enough there.)
  if (app === "admin") await expect(page).not.toHaveURL(/login/, { timeout: 30_000 });
  else await page.waitForURL(/dashboard/, { timeout: 30_000 });

  const seen = new Set<string>();
  const cameFrom = new Map<string, string>(); // page → the page whose link led to it
  const queue = [app === "admin" ? "/" : "/dashboard"];
  const findings: Finding[] = [];
  let current = "";
  page.on("pageerror", (e) => findings.push({ path: current, problem: "uncaught error", detail: e.message.slice(0, 300) }));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = m.text();
    if (NOISE.some((n) => n.test(text))) return;
    findings.push({ path: current, problem: "console error", detail: text.slice(0, 300) });
  });

  while (queue.length && seen.size < maxPages) {
    const path = queue.shift()!;
    if (seen.has(path)) continue;
    seen.add(path);
    current = path;
    await page.goto(path).catch((e) => findings.push({ path, problem: "navigation failed", detail: String(e).slice(0, 200) }));
    await page.waitForTimeout(2_500); // data loads over a live Firestore connection
    const text = (await page.locator("body").innerText().catch(() => "")).trim();
    if (text.length < 40) findings.push({ path, problem: "blank page", detail: text });
    if (/page not found|404|doesn.t exist/i.test(text) && !/^\/(not-found|404)/.test(path)) {
      findings.push({ path, problem: "not found screen", detail: page.url() });
    }
    const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute("href") || ""));
    for (const href of hrefs) {
      if (!href.startsWith("/") || href.startsWith("//") || SKIP.some((s) => s.test(href))) continue;
      const clean = href.split("#")[0];
      if (clean && !seen.has(clean) && !queue.includes(clean)) {
        queue.push(clean);
        cameFrom.set(clean, path);
      }
    }
  }
  for (const f of findings) f.from = cameFrom.get(f.path);
  await context.close();
  mkdirSync("e2e/test-results", { recursive: true });
  writeFileSync(`e2e/test-results/crawl-${app}.json`, JSON.stringify({ visited: [...seen], findings, cameFrom: Object.fromEntries(cameFrom) }, null, 2));
  return { visited: [...seen], findings };
}

test.describe("J-18: crawl every page", () => {
  test.setTimeout(15 * 60_000);
  for (const [app, baseURL, uid] of [
    ["user", "http://localhost:5173", "qa-customer"],
    ["provider", "http://localhost:5174", "qa-seller"],
    ["admin", "http://localhost:5175", "qa-admin"],
  ] as const) {
    test(`${app} app (${uid})`, async ({ browser }) => {
      const { visited, findings } = await crawl(browser, app, baseURL, uid);
      console.log(`${app}: ${visited.length} pages, ${findings.length} findings`);
      expect(visited.length).toBeGreaterThan(5);
      expect(findings, JSON.stringify(findings, null, 2)).toEqual([]);
    });
  }
});
