import { test, expect, type Page } from "@playwright/test";
import { hold } from "./hold";
import { signIn } from "./accounts";

// PERF-03: on a bad connection, money actions fail clearly and can be retried.
//  - Offline: pressing "Pay" says the connection is the problem and nothing was sent (it used to
//    say "internal", BUG-065); back online, the same button works.
//  - Slow 3G: the page still loads and the button waits, disabled, for the answer.
// The backend request is caught in the browser and answered by the test (hold.ts).

const toast = (page: Page, text: RegExp | string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const CONNECTION = /You're offline or your connection dropped, so nothing was sent/;

test.skip(({ isMobile }) => isMobile, "network emulation through Chrome DevTools: desktop project");

test("offline: wallet top-up says the connection is the problem, then works once back online", async ({ page, context }) => {
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto("/wallet");
  await page.getByRole("button", { name: "Top Up Wallet" }).first().click();
  await page.getByPlaceholder("e.g. 15000").fill("2000");
  const pay = page.getByRole("button", { name: /Proceed to Pay ₦2,000/ });
  // Offline, with the real network: the request can't leave the device.
  await context.setOffline(true);
  await pay.click();
  await expect(toast(page, CONNECTION)).toBeVisible({ timeout: 20_000 });
  await expect(toast(page, /^internal/)).toHaveCount(0);
  await expect(pay).toBeEnabled();
  // Back online: the same button sends exactly one request (caught and answered here).
  await context.setOffline(false);
  const held = await hold(page, ["initializeWalletTopUp"]);
  await page.waitForTimeout(1500);
  await pay.click();
  await expect.poll(() => held.calls.length).toBe(1);
  await held.fail("Paystack is unavailable right now");
  await expect(toast(page, /Paystack is unavailable right now/)).toBeVisible();
});

// The production build, as users get it (the dev server sends hundreds of unbundled files):
// `cd apps/user && npm run build && npx vite preview --port 4173 --host 127.0.0.1`.
const BUILD = process.env.PERF_BASE_URL || "http://127.0.0.1:4173";

test("slow 3G: the wallet loads and top-up waits, disabled, for the answer", async ({ browser }) => {
  test.setTimeout(4 * 60_000);
  const up = await fetch(BUILD).then((r) => r.ok).catch(() => false);
  test.skip(!up, `start the production build on ${BUILD} (see above)`);
  const ctx = await browser.newContext({ baseURL: BUILD });
  const page = await ctx.newPage();
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  // Chrome DevTools' "Slow 3G": 2 s round trip, ~50 KB/s down, ~50 KB/s up.
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 2000, downloadThroughput: 50 * 1024, uploadThroughput: 50 * 1024 });
  const held = await hold(page, ["initializeWalletTopUp"]);
  const started = Date.now();
  await page.goto("/wallet");
  await expect(page.getByRole("heading", { name: "My Wallet" })).toBeVisible({ timeout: 90_000 });
  console.log(`wallet visible after ${((Date.now() - started) / 1000).toFixed(1)} s on slow 3G`);
  await page.getByRole("button", { name: "Top Up Wallet" }).first().click();
  await page.getByPlaceholder("e.g. 15000").fill("2000");
  await page.getByRole("button", { name: /Proceed to Pay ₦2,000/ }).dblclick();
  await expect.poll(() => held.calls.length, { timeout: 30_000 }).toBe(1);
  await expect(page.getByRole("button", { name: /Connecting Paystack/ })).toBeDisabled();
  await page.waitForTimeout(3000);
  expect(held.calls).toHaveLength(1);
  await held.fail("Paystack is unavailable right now");
  await expect(toast(page, /Paystack is unavailable right now/)).toBeVisible({ timeout: 30_000 });
  await ctx.close();
});
