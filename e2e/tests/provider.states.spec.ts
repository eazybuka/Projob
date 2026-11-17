import { test, expect, type Browser, type Page } from "@playwright/test";
import { signIn } from "./accounts";

// UI-05 in the seller app: empty list pages say so, and a page opened offline waits for the
// connection instead of the error screen. qa-expert sells nothing: no products or orders.

const ERROR_SCREEN = /Something didn.t go as planned/;

const go = (page: Page, path: string) =>
  page.evaluate((p) => { history.pushState({}, "", p); dispatchEvent(new PopStateEvent("popstate")); }, path);

test("empty states: a provider who sells nothing sees it said plainly", async ({ page }) => {
  await signIn(page, "qa-expert", "/");
  await page.waitForURL(/dashboard/);
  for (const [path, message] of [
    ["/marketplace/products", /No products yet/],
    ["/marketplace/orders", /No orders in this view/],
  ] as const) {
    await page.goto(path);
    await expect(page.getByText(message).first(), `${path} shows its empty state`).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(ERROR_SCREEN)).toHaveCount(0);
  }
});

test("offline: a page never opened before waits for the connection instead of the error screen", async ({ browser }: { browser: Browser }) => {
  const ctx = await browser.newContext({ baseURL: String(test.info().project.use.baseURL) });
  const page = await ctx.newPage();
  await signIn(page, "qa-expert", "/");
  await page.waitForURL(/dashboard/);
  await page.waitForTimeout(2000);
  await ctx.setOffline(true);
  await go(page, "/marketplace/products");
  await page.waitForTimeout(6000);
  await expect(page.getByText(ERROR_SCREEN)).toHaveCount(0);
  await ctx.setOffline(false);
  await expect(page.getByText(/No products yet/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(ERROR_SCREEN)).toHaveCount(0);
  await ctx.close();
});
