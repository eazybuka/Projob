import { test, expect } from "@playwright/test";
import { account } from "./accounts";

test("a QA admin signs in to the admin app", async ({ page }) => {
  const admin = account("qa-admin");
  await page.goto("/auth/login");
  await page.locator('input[type="email"]').first().fill(admin.email);
  await page.locator('input[type="password"]').first().fill(admin.password);
  await page.getByRole("button", { name: /sign in|log in|login/i }).first().click();
  await expect(page).not.toHaveURL(/login/, { timeout: 30_000 });
});
