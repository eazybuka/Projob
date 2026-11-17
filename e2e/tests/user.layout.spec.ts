import { test, expect, type Browser, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "fs";
import { signIn } from "./accounts";
import { readState } from "./state";

// UI-01: the main pages at phone, tablet and laptop widths must not scroll sideways or have
// content running off the right edge. Each finding names the widest offending element. A
// screenshot of every page and width goes to e2e/test-results/layout/, and the findings to
// e2e/test-results/layout-<app>.json.
const WIDTHS = [
  { name: "360 Android", width: 360, height: 740 },
  { name: "390 iPhone", width: 390, height: 844 },
  { name: "768 tablet", width: 768, height: 1024 },
  { name: "1280 laptop", width: 1280, height: 800 },
];

interface Finding { app: string; path: string; width: string; overflowPx: number; culprit: string }

/** How far the page overflows to the right, and the element sticking out furthest. */
async function overflow(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const scroll = document.documentElement.scrollWidth - vw;
    let culprit = "";
    let worst = 0;
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      const r = (el as HTMLElement).getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Ignore anything inside a container that scrolls or clips on its own (carousels, tables).
      let clipped = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX;
        if (ox === "auto" || ox === "scroll" || ox === "hidden" || ox === "clip") { clipped = true; break; }
      }
      if (clipped) continue;
      const over = r.right - vw;
      if (over > worst + 0.5) {
        worst = over;
        const h = el as HTMLElement;
        const cls = typeof h.className === "string" ? h.className.split(/\s+/).slice(0, 4).join(".") : "";
        culprit = `<${h.tagName.toLowerCase()}${cls ? "." + cls : ""}> "${(h.innerText || "").slice(0, 40).replace(/\s+/g, " ")}"`;
      }
    }
    return { scroll: Math.round(scroll), worst: Math.round(worst), culprit };
  });
}

async function check(browser: Browser, app: string, baseURL: string, uid: string | null, paths: string[]) {
  const findings: Finding[] = [];
  mkdirSync("e2e/test-results/layout", { recursive: true });
  for (const w of WIDTHS) {
    const context = await browser.newContext({ baseURL, viewport: { width: w.width, height: w.height }, hasTouch: w.width < 800, isMobile: w.width < 800 });
    const page = await context.newPage();
    if (uid) {
      await signIn(page, uid, app === "user" ? "/sign-in" : "/");
      await page.waitForURL(/dashboard/, { timeout: 30_000 });
    }
    for (const path of paths) {
      await page.goto(path);
      await page.waitForTimeout(2_500);
      const o = await overflow(page);
      const name = `${app}${path.replace(/[/?=&]+/g, "_")}-${w.width}`.slice(0, 120);
      await page.screenshot({ path: `e2e/test-results/layout/${name}.png`, fullPage: true });
      if (o.scroll > 1 || o.worst > 1) {
        findings.push({ app, path, width: w.name, overflowPx: Math.max(o.scroll, o.worst), culprit: o.culprit });
      }
    }
    await context.close();
  }
  writeFileSync(`e2e/test-results/layout-${app}.json`, JSON.stringify(findings, null, 2));
  return findings;
}

test.describe("UI-01: no sideways scrolling at phone, tablet and laptop widths", () => {
  test.setTimeout(20 * 60_000);
  const s = readState();

  test("user app, signed in", async ({ browser }) => {
    const paths = [
      "/dashboard", "/marketplace", "/marketplace/search?q=qa", "/cart", "/order", "/events", "/courses",
      "/field-experts", "/wallet", "/messages", "/notifications", "/settings", "/providers/qa-seller",
      ...(s.productId ? [`/marketplace/product/${s.productId}`] : []),
      ...(s.eventId ? [`/events/${s.eventId}`] : []),
      ...(s.courseId ? [`/courses/${s.courseId}`] : []),
    ];
    const findings = await check(browser, "user", "http://localhost:5173", "qa-customer-2", paths);
    expect(findings, JSON.stringify(findings, null, 2)).toEqual([]);
  });

  test("user app, signed out", async ({ browser }) => {
    const findings = await check(browser, "guest", "http://localhost:5173", null, ["/sign-in", "/sign-up", "/forgot-password", "/dashboard", "/marketplace"]);
    expect(findings, JSON.stringify(findings, null, 2)).toEqual([]);
  });

  test("provider app (seller)", async ({ browser }) => {
    const paths = ["/dashboard", "/marketplace/products", "/marketplace/products/new", "/marketplace/orders", "/marketplace/promoters", "/events", "/messages", "/notifications"];
    const findings = await check(browser, "provider", "http://localhost:5174", "qa-seller", paths);
    expect(findings, JSON.stringify(findings, null, 2)).toEqual([]);
  });
});
