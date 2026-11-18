import { test, expect, type Page } from "@playwright/test";
import { account, signIn } from "./accounts";

// J-02 (customer app), on production: sign-in with a wrong and the right password, staying signed
// in across a reload, sign-out (private pages then ask for sign-in again, and Back doesn't show
// them), and a private page opened while signed out returns there after sign-in.
// Email-code sign-up and forgot password: user.auth-email.spec.ts. Google sign-in: manual
// (Google refuses automated browsers).

const toast = (page: Page, text: RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

async function signOut(page: Page) {
  // The menu behind the name in the header (the sidebar has its own sign-out button too).
  await page.getByRole("button", { name: "User menu" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
}

test("a wrong password is refused with a clear message, and the right one signs in", async ({ page }) => {
  const a = account("qa-customer");
  await page.goto("/sign-in");
  await page.locator('input[type="email"]').first().fill(a.email);
  await page.locator('input[type="password"]').first().fill(`${a.password}-wrong`);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(toast(page, /Incorrect email or password/)).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/sign-in/);
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await page.waitForURL(/dashboard/, { timeout: 30_000 });
});

test("stays signed in across a reload; signing out locks the private pages again", async ({ page }) => {
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto("/wallet");
  await expect(page.getByRole("heading", { name: "My Wallet" })).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(page.getByRole("heading", { name: "My Wallet" })).toBeVisible({ timeout: 20_000 });

  await signOut(page);
  await expect(toast(page, /Signed out/)).toBeVisible({ timeout: 15_000 });
  await page.waitForURL((u) => !/\/wallet/.test(u.pathname), { timeout: 15_000 });
  // Private pages ask for sign-in again, also through Back.
  await page.goBack();
  await expect(page.getByRole("heading", { name: "My Wallet" })).toHaveCount(0, { timeout: 10_000 });
  await page.goto("/wallet");
  await page.waitForURL(/sign-in/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "My Wallet" })).toHaveCount(0);
});

test("a private page opened while signed out comes back after sign-in", async ({ page }) => {
  const a = account("qa-customer");
  await page.goto("/notifications");
  await page.waitForURL(/sign-in/, { timeout: 20_000 });
  await page.locator('input[type="email"]').first().fill(a.email);
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await page.waitForURL(/\/notifications/, { timeout: 30_000 });
  await expect(page.getByText("Notifications Center")).toBeVisible();
});
