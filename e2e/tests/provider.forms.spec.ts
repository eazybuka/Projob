import { test, expect, type Page } from "@playwright/test";
import { hold } from "./hold";
import { signIn } from "./accounts";
import { db } from "./db";

// UI-04 in the seller app: nothing is sent while something is missing, a form sends exactly once
// however fast it's pressed, the button is disabled until the answer comes back, and a failure
// is shown and can be retried. Backend requests are caught and answered in the browser
// (hold.ts): no withdrawal, payment or campaign is created on production.

const toast = (page: Page, text: RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test.beforeEach(async ({ page }) => {
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
});

test("withdrawal: below ₦1,000 can't be sent; one request; error shown and retryable", async ({ page }) => {
  // The account-name check is answered here too, so no Paystack lookup is used.
  const resolve = await hold(page, ["resolveBankAccount"]);
  const held = await hold(page, ["requestWithdrawal"]);
  await page.goto("/wallet/withdraw-funds");
  await page.getByRole("combobox").last().click();
  await page.getByRole("option").first().click();
  await page.getByPlaceholder("0123456789").fill("0000000000");
  await page.getByRole("button", { name: /Verify Name/ }).click();
  await expect.poll(() => resolve.calls.length).toBe(1);
  await resolve.succeed({ success: true, accountName: "QA SELLER", accountNumber: "0000000000" });
  await expect(toast(page, /Account verified: QA SELLER/)).toBeVisible();

  await page.getByPlaceholder("e.g. 25000").fill("500");
  await expect(page.getByRole("button", { name: /Confirm Withdrawal of ₦500/ })).toBeDisabled();
  await page.getByPlaceholder("e.g. 25000").fill("1000");
  const confirm = page.getByRole("button", { name: /Confirm Withdrawal of ₦1,000/ });
  await confirm.dblclick();
  await expect.poll(() => held.calls.length).toBe(1);
  await page.waitForTimeout(1000);
  expect(held.calls).toHaveLength(1);
  await expect(page.locator("button").filter({ hasText: /Withdraw|Processing|Submitting/ }).last()).toBeDisabled();
  await held.fail("Withdrawals are paused for maintenance");
  await expect(toast(page, /Withdrawals are paused for maintenance/)).toBeVisible();
  await expect(confirm).toBeEnabled();
});

test("top-up: below ₦100 can't be sent; one request; error shown and retryable", async ({ page }) => {
  const held = await hold(page, ["initializeWalletTopUp"]);
  await page.goto("/wallet/topup-wallet");
  const amount = page.getByPlaceholder("e.g. 15000");
  await amount.fill("50");
  await expect(page.getByRole("button", { name: /Proceed to Pay/ })).toBeDisabled();
  await amount.fill("2000");
  const pay = page.getByRole("button", { name: /Proceed to Pay ₦2,000/ });
  await pay.dblclick();
  await expect.poll(() => held.calls.length).toBe(1);
  await expect(page.getByRole("button", { name: /Connecting to Paystack/ })).toBeDisabled();
  await page.waitForTimeout(1000);
  expect(held.calls).toHaveLength(1);
  await held.fail("Paystack is unavailable right now");
  await expect(toast(page, /Paystack is unavailable right now/)).toBeVisible();
  await expect(pay).toBeEnabled();
});

test("promoter campaign: a missing title is shown under the field; saved once; error shown", async ({ page }) => {
  const held = await hold(page, ["upsertPromoCampaign"]);
  await page.goto("/marketplace/promoters");
  await page.getByRole("button", { name: /New campaign/ }).click();
  const draft = page.getByRole("button", { name: "Save as draft" });
  await draft.click();
  const titleError = page.getByText("Give the campaign a title (at least 3 characters).");
  await expect(titleError).toBeVisible();
  await expect(page.getByPlaceholder("e.g. Festive sale")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByPlaceholder("e.g. Festive sale")).toBeFocused();
  expect(held.calls).toHaveLength(0);

  await page.getByPlaceholder("e.g. Festive sale").fill("QA forms check (never saved)");
  await expect(titleError).toHaveCount(0); // cleared as soon as the field changes
  await draft.dblclick();
  if (held.calls.length === 0 && (await page.getByText("Choose at least one product.").isVisible())) {
    await page.locator("#campaign-products label").first().click();
    await draft.dblclick();
  }
  await expect.poll(() => held.calls.length).toBe(1);
  await expect(draft).toBeDisabled();
  await page.waitForTimeout(1000);
  expect(held.calls).toHaveLength(1);
  await held.fail("Commission must be between 1% and 50%", "INVALID_ARGUMENT");
  await expect(toast(page, /Commission must be between/)).toBeVisible();
  await expect(draft).toBeEnabled();
});

test("new product: missing fields are shown under each field, and nothing is created", async ({ page }) => {
  const count = async () => (await db().collection("products").where("providerId", "==", "qa-seller").get()).size;
  const before = await count();
  await page.goto("/marketplace/products/new");
  await page.getByRole("button", { name: "Publish Product" }).click();
  const fieldErrors = page.locator("form p.text-red-600");
  await expect(fieldErrors.first()).toBeVisible();
  expect(await fieldErrors.count()).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(2000);
  expect(await count()).toBe(before);
});
