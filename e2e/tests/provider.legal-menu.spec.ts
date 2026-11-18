import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";

// The seller app's menu opens the customer app's Help, Terms and Privacy pages in a new tab.
test("the partner menu links to Help, Terms and Privacy", async ({ page, context }) => {
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  await page.getByRole("button", { name: "Partner menu" }).click();
  // BUG-076: a KYC-approved seller is shown as verified, not "Pending KYC".
  await expect(page.getByRole("menu").getByText("Verified")).toBeVisible();
  await expect(page.getByRole("menu").getByText("Pending KYC")).toHaveCount(0);
  for (const name of ["Help Center", "Terms of Service", "Privacy Policy"]) {
    await expect(page.getByRole("menuitem", { name })).toBeVisible();
  }
  await page.screenshot({ path: "e2e/test-results/menu-legal-provider.png" });
  const [tab] = await Promise.all([context.waitForEvent("page"), page.getByRole("menuitem", { name: "Privacy Policy" }).click()]);
  await tab.waitForLoadState();
  expect(tab.url()).toMatch(/\/privacy$/);
});
