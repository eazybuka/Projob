import { test, expect, type Browser, type Page } from "@playwright/test";
import { signIn } from "./accounts";

// UI-05: list pages show a loading state while their data loads (never "nothing here" too
// early), a clear empty state when there is nothing, and survive the connection dropping.
// qa-customer-2 has no orders, payments, tickets, cart, wishlist or notifications.
// The apps keep a copy of what they've read on the device, so each check that depends on data
// not being there yet starts in a fresh browser.

const FIRESTORE = /firestore\.googleapis\.com/;
const ERROR_SCREEN = /Something didn.t go as planned/;

/** A fresh browser, signed in, on the dashboard. */
async function fresh(browser: Browser, uid: string) {
  const ctx = await browser.newContext({ baseURL: String(test.info().project.use.baseURL) });
  const page = await ctx.newPage();
  await signIn(page, uid);
  await page.waitForURL(/dashboard/);
  await page.waitForTimeout(2000);
  return { ctx, page };
}

/** Move within the app, as a link would (no reload). */
const go = (page: Page, path: string) =>
  page.evaluate((p) => { history.pushState({}, "", p); dispatchEvent(new PopStateEvent("popstate")); }, path);

test("empty states: each personal list says there's nothing yet", async ({ page }) => {
  await signIn(page, "qa-customer-2");
  await page.waitForURL(/dashboard/);
  for (const [path, message] of [
    ["/order", "No Marketplace Purchases Yet"],
    ["/wallet", "No transactions yet"],
    ["/notifications", "All Caught Up!"],
    ["/cart", "Your cart is empty"],
    ["/marketplace/wishlist", "Your Wishlist is Empty"],
    ["/bookings", "No Marketplace Purchases Yet"], // was a blank page
  ]) {
    await page.goto(path);
    await expect(page.getByText(message).first(), `${path} shows "${message}"`).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(ERROR_SCREEN)).toHaveCount(0);
  }
});

for (const [path, loading, empty, loaded] of [
  ["/events", /Loading/i, /No events/i, /All Events/],
  ["/courses", /Loading courses catalog/i, /No courses found/, /Available Courses/],
  ["/field-experts", /Discovering certified field experts/i, /No field experts are currently active/, /Certified Field Experts/],
] as const) {
  test(`loading state: ${path} shows it's loading, not "nothing found", while data is slow`, async ({ browser }) => {
    const { ctx, page } = await fresh(browser, "qa-customer-2");
    await page.route(FIRESTORE, async (r) => { await new Promise((ok) => setTimeout(ok, 8000)); await r.continue().catch(() => {}); });
    await go(page, path);
    await expect(page.getByText(loading).first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(empty)).toHaveCount(0);
    await page.unroute(FIRESTORE);
    await expect(page.getByText(loaded).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(empty)).toHaveCount(0);
    await ctx.close();
  });
}

test("offline: a page never opened before waits for the connection instead of the error screen", async ({ browser }) => {
  // The dev server has no service worker, so this is the worst case: the page's code itself
  // can't be downloaded (as on a first visit, before the service worker has saved the files).
  const { ctx, page } = await fresh(browser, "qa-customer-2");
  await ctx.setOffline(true);
  await go(page, "/wallet");
  // One notice, at the bottom, clear of the header (there used to be three, covering it).
  const notice = page.getByText("You are currently offline");
  await expect(notice).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/You are offline/)).toHaveCount(0);
  const box = await notice.boundingBox();
  expect(box!.y, "the offline notice sits in the lower half").toBeGreaterThan((page.viewportSize()!.height) / 2);
  await page.waitForTimeout(5000);
  await expect(page.getByText(ERROR_SCREEN)).toHaveCount(0);
  await ctx.setOffline(false);
  await expect(page.getByRole("heading", { name: "My Wallet" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(ERROR_SCREEN)).toHaveCount(0);
  await ctx.close();
});

test("partial figures: the wallet says it's updating until the server has answered", async ({ browser }) => {
  const { ctx, page } = await fresh(browser, "qa-customer");
  await page.route(FIRESTORE, async (r) => { await new Promise((ok) => setTimeout(ok, 8000)); await r.continue().catch(() => {}); });
  await go(page, "/wallet");
  await expect(page.getByText("Updating…").first()).toBeVisible({ timeout: 6000 });
  await page.unroute(FIRESTORE);
  await expect(page.getByText("Updating…")).toHaveCount(0, { timeout: 40_000 });
  await ctx.close();
});
