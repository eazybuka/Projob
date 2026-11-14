import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";

// J-01 / J-02 smoke: the user app loads for guests and a QA customer can sign in.
test("guests can browse the marketplace without signing in", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/marketplace");
  await expect(page).toHaveURL(/marketplace/);
  await expect(page.locator("body")).not.toContainText(/something went wrong/i);
  expect(errors, "uncaught errors on the page").toEqual([]);
});

test("a QA customer signs in and reaches the dashboard", async ({ page }) => {
  await signIn(page, "qa-customer");
  await expect(page).toHaveURL(/dashboard/, { timeout: 30_000 });
});
