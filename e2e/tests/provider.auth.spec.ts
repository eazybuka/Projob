import { test, expect, type Page } from "@playwright/test";
import { account, signIn } from "./accounts";

// J-02 (seller app), on production: wrong and right password, staying signed in across a reload,
// and sign-out locking the private pages again.

const toast = (page: Page, text: RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("a wrong password is refused with a clear message, and the right one signs in", async ({ page }) => {
  const a = account("qa-seller");
  await page.goto("/");
  await page.locator('input[type="email"]').first().fill(a.email);
  await page.locator('input[type="password"]').first().fill(`${a.password}-wrong`);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await expect(toast(page, /Incorrect email or password/)).toBeVisible({ timeout: 20_000 });
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
  await page.waitForURL(/dashboard/, { timeout: 30_000 });
});

test("stays signed in across a reload; signing out locks the private pages again", async ({ page }) => {
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  await page.goto("/wallet");
  await expect(page).toHaveURL(/\/wallet/);
  await page.reload();
  await page.waitForTimeout(3000);
  await expect(page).toHaveURL(/\/wallet/);
  await page.getByRole("button", { name: "Partner menu" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
  await page.waitForURL((u) => u.pathname === "/" || /sign/.test(u.pathname), { timeout: 15_000 });
  await page.goto("/wallet");
  await page.waitForTimeout(3000);
  await expect(page.locator('input[type="password"]').first()).toBeVisible(); // asked to sign in
  expect(new URL(page.url()).pathname).not.toBe("/wallet");
});
