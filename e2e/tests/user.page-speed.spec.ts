import { test, expect, devices, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "fs";
import { readState } from "./state";

// PERF-01: how fast the key pages show for a first-time guest on a mid-range phone over slow 4G,
// measured in Chrome (the same core numbers Lighthouse reports): FCP (first content), LCP (main
// content), CLS (layout jumps) and TBT (main thread blocked by long tasks). Runs against a
// production build: `npm run build --workspace=user` then
// `cd apps/user && npx vite preview --port 4173 --host 127.0.0.1`. Results go to
// e2e/test-results/page-speed.json. Budgets are Google's "good" thresholds for CLS, and
// "needs improvement" limits for LCP/TBT on this deliberately slow profile.
const BASE = process.env.PERF_BASE_URL || "http://127.0.0.1:4173";
const SLOW_4G = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };
const BUDGET = { lcpMs: 4000, cls: 0.1, tbtMs: 600 };
// Pages whose main content waits for live Firestore data and a picture (event and course cards,
// the product photo on a cold visit): their LCP follows Google's response time from wherever the
// test runs, which swung 3–5 s between back-to-back runs of unchanged code (2026-11-17). They are
// reported (an annotation per page) but not pass/fail; layout shift and blocking still are.
const dataBound = (path: string) => /^\/(events|courses)$|^\/marketplace\/product\//.test(path);

async function measure(page: Page, path: string) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", SLOW_4G);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    const w = window as unknown as { __perf: { lcp: number; cls: number; tbt: number } };
    w.__perf = { lcp: 0, cls: 0, tbt: 0 };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__perf.cls += e.value;
    }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.tbt += Math.max(0, e.duration - 50); }).observe({ type: "longtask", buffered: true });
  });
  const started = Date.now();
  await page.goto(BASE + path, { waitUntil: "load", timeout: 120_000 });
  await page.waitForTimeout(6_000); // let lazy pages, data and images settle
  const r = await page.evaluate(() => {
    const w = window as unknown as { __perf: { lcp: number; cls: number; tbt: number } };
    const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0;
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const bytes = performance.getEntriesByType("resource").reduce((s, e) => s + ((e as PerformanceResourceTiming).transferSize || 0), nav?.transferSize || 0);
    return { fcp, lcp: w.__perf.lcp, cls: w.__perf.cls, tbt: w.__perf.tbt, load: nav ? nav.loadEventEnd : 0, bytes };
  });
  await cdp.detach();
  return { path, ...r, wall: Date.now() - started };
}

test.use({ ...devices["Pixel 7"] });

test("PERF-01: key pages are quick enough on a mid-range phone over slow 4G", async ({ browser }) => {
  test.setTimeout(10 * 60_000);
  const s = readState();
  const paths = ["/sign-in", "/dashboard", "/marketplace", ...(s.productId ? [`/marketplace/product/${s.productId}`] : []), "/events", "/courses"];
  const results = [];
  for (const path of paths) {
    const context = await browser.newContext({ ...devices["Pixel 7"] }); // a cold cache: a first-time visitor
    const page = await context.newPage();
    results.push(await measure(page, path));
    await context.close();
  }
  mkdirSync("e2e/test-results", { recursive: true });
  writeFileSync("e2e/test-results/page-speed.json", JSON.stringify(results, null, 2));
  for (const r of results) {
    console.log(`${r.path.padEnd(44)} FCP ${(r.fcp / 1000).toFixed(1)}s  LCP ${(r.lcp / 1000).toFixed(1)}s  CLS ${r.cls.toFixed(3)}  TBT ${Math.round(r.tbt)}ms  ${(r.bytes / 1e3).toFixed(0)} kB`);
  }
  for (const r of results) {
    if (dataBound(r.path)) test.info().annotations.push({ type: "LCP (data-bound, not gated)", description: `${r.path}: ${(r.lcp / 1000).toFixed(1)}s` });
    else expect.soft(r.lcp, `${r.path} LCP`).toBeLessThanOrEqual(BUDGET.lcpMs);
    expect.soft(r.cls, `${r.path} CLS`).toBeLessThanOrEqual(BUDGET.cls);
    expect.soft(r.tbt, `${r.path} TBT`).toBeLessThanOrEqual(BUDGET.tbtMs);
  }
});
