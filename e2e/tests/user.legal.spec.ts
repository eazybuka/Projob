import { test, expect } from "@playwright/test";

// BUG-066: every EazyBuka email links to /help and /privacy; both open signed out, not the 404 page.
for (const [path, heading, text] of [
  ["/privacy", "Privacy Policy", /Privacy at a glance/],
  ["/help", "Help Center", /Contact us/],
  ["/terms", "Terms of Service", /The essentials/],
] as const) {
  test(`${path} opens signed out`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(text).first()).toBeVisible();
    await expect(page.getByText(/This destination is unmapped/)).toHaveCount(0);
  });
}
