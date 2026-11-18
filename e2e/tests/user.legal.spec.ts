import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";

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

test("the user menu links to Help, Terms and Privacy", async ({ page, isMobile }) => {
  test.skip(isMobile, "the same menu on phones; checked on desktop");
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.getByRole("button", { name: "User menu" }).click();
  for (const name of ["Help Center", "Terms of Service", "Privacy Policy"]) {
    await expect(page.getByRole("menuitem", { name })).toBeVisible();
  }
  await page.screenshot({ path: "e2e/test-results/menu-legal-user.png" });
  await page.getByRole("menuitem", { name: "Terms of Service" }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeVisible();
});
