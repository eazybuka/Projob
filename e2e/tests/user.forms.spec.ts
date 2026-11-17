import { test, expect, type Page } from "@playwright/test";
import { hold } from "./hold";
import { signIn } from "./accounts";
import { db } from "./db";

// UI-04: forms tell the person what's missing next to the field, send nothing while it's
// missing, and send exactly once however fast the button is pressed, with the button disabled
// until the answer comes back. Every backend request here is caught in the browser and answered
// by the test (see hold.ts), so nothing real is created or sent on production.

const toast = (page: Page, text: RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test.describe("guest forms", () => {
  test("sign-in: inline errors, one request, button disabled while signing in, error shown", async ({ page }) => {
    await page.goto("/sign-in");
    const held = await hold(page, ["accounts:signInWithPassword"]);
    const submit = page.getByRole("button", { name: "Sign In", exact: true });
    await submit.click();
    await expect(page.getByText("Please enter a valid email address.")).toBeVisible();
    await expect(page.getByText("Password must be at least 6 characters.")).toBeVisible();
    expect(held.calls).toHaveLength(0);

    await page.getByPlaceholder("name@example.com").fill("qa-forms@example.com");
    await page.getByPlaceholder("Enter your password").fill("not-the-password");
    await submit.dblclick();
    await expect.poll(() => held.calls.length).toBe(1);
    await expect(page.locator('button[type="submit"]')).toBeDisabled();
    await page.waitForTimeout(1000);
    expect(held.calls).toHaveLength(1);
    await held.fail("INVALID_LOGIN_CREDENTIALS");
    await expect(toast(page, /Incorrect email or password/)).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeEnabled();
  });

  test("sign-up: inline errors for each field, the code is requested once", async ({ page }) => {
    await page.goto("/sign-up");
    const held = await hold(page, ["startEmailSignup"]);
    const submit = page.getByRole("button", { name: "Continue", exact: true });
    await submit.click();
    for (const message of ["Enter your first name.", "Enter your last name.", "Please enter a valid email address.", "Use at least 8 characters."]) {
      await expect(page.getByText(message)).toBeVisible();
    }
    await page.getByPlaceholder("At least 8 characters").fill("abcdefgh");
    await expect(page.getByText("Include at least one number.")).toBeVisible();
    expect(held.calls).toHaveLength(0);

    await page.getByPlaceholder("John", { exact: true }).fill("Forms");
    await page.getByPlaceholder("Doe", { exact: true }).fill("Check");
    await page.getByPlaceholder("john@example.com").fill("qa-forms@example.com");
    await page.getByPlaceholder("At least 8 characters").fill("abcdefg1");
    await submit.dblclick();
    await expect.poll(() => held.calls.length).toBe(1);
    await page.waitForTimeout(1000);
    expect(held.calls).toHaveLength(1);
    // The server says the email is taken: back to the form, with the reason under the email.
    await held.fail("An account already exists", "ALREADY_EXISTS");
    await expect(page.getByText("This email already has an account.").first()).toBeVisible();
    await expect(page.getByPlaceholder("john@example.com")).toBeVisible();
  });

  test("forgot password: inline error, one request, error shown", async ({ page }) => {
    await page.goto("/forgot-password");
    const held = await hold(page, ["sendPasswordResetLink"]);
    const submit = page.locator('button[type="submit"]');
    await submit.click();
    await expect(page.getByText("Please enter a valid email address.")).toBeVisible();
    expect(held.calls).toHaveLength(0);

    await page.getByPlaceholder("name@example.com").fill("qa-forms@example.com");
    await submit.dblclick();
    await expect.poll(() => held.calls.length).toBe(1);
    await expect(submit).toBeDisabled();
    await page.waitForTimeout(1000);
    expect(held.calls).toHaveLength(1);
    await held.fail("Too many requests", "RESOURCE_EXHAUSTED");
    await expect(toast(page, /Too many requests/)).toBeVisible();
    await expect(submit).toBeEnabled();
  });
});

test.describe("money forms (QA customer)", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, "qa-customer");
    await page.waitForURL(/dashboard/);
  });

  test("wallet top-up: below ₦100 can't be sent; one request; error shown and retryable", async ({ page }) => {
    await page.goto("/wallet");
    const held = await hold(page, ["initializeWalletTopUp"]);
    await page.getByRole("button", { name: "Top Up Wallet" }).first().click();
    const amount = page.getByPlaceholder("e.g. 15000");
    await amount.fill("50");
    await expect(page.getByRole("button", { name: /Proceed to Pay/ })).toBeDisabled();
    await amount.fill("2000");
    const pay = page.getByRole("button", { name: /Proceed to Pay ₦2,000/ });
    await pay.dblclick();
    await expect.poll(() => held.calls.length).toBe(1);
    await expect(page.getByRole("button", { name: /Connecting Paystack/ })).toBeDisabled();
    await page.waitForTimeout(1000);
    expect(held.calls).toHaveLength(1);
    await held.fail("Paystack is unavailable right now");
    await expect(toast(page, /Paystack is unavailable right now/)).toBeVisible();
    await expect(pay).toBeEnabled();
  });

  test("checkout: missing delivery details shown on the fields; the order is placed once", async ({ page }) => {
    const cart = await db().collection("cart").where("userId", "==", "qa-customer").get();
    await Promise.all(cart.docs.map((d) => d.ref.delete()));
    try {
      const products = await db().collection("products").where("providerId", "==", "qa-seller").where("status", "==", "active").get();
      const product = products.docs.find((d) => Number(d.data().stock) > 0);
      expect(product, "an active QA product in stock").toBeTruthy();
      await page.goto(`/marketplace/product/${product!.id}`);
      await page.getByRole("button", { name: "Buy Now" }).click();
      await page.waitForURL(/\/cart/);
      await page.getByRole("button", { name: /Checkout Marketplace Products/ }).click();
      await page.waitForURL(/marketplace\/checkout/);
      const held = await hold(page, ["placeProductOrder"]);
      await page.getByRole("button", { name: /Local Pickup/ }).click();
      await page.getByRole("radio", { name: /Debit Card \/ Bank Transfer/ }).check();
      await page.getByPlaceholder("Your full name").fill("");
      await page.getByPlaceholder("e.g. 08012345678").fill("");
      const pay = page.getByRole("button", { name: /^Pay ₦/ });
      await pay.click();
      // The browser's own "Please fill out this field." bubble, on the name field.
      const nameField = page.getByPlaceholder("Your full name");
      expect(await nameField.evaluate((el: HTMLInputElement) => el.validationMessage)).not.toBe("");
      expect(held.calls).toHaveLength(0);

      await page.getByPlaceholder("Your full name").fill("QA Customer");
      await page.getByPlaceholder("e.g. 08012345678").fill("08000000000");
      await pay.dblclick();
      await expect.poll(() => held.calls.length).toBe(1);
      await page.waitForTimeout(1000);
      expect(held.calls).toHaveLength(1);
      await expect(page.getByRole("button", { name: "Securing Escrow..." })).toBeDisabled();
      await held.fail("Only 0 of \"QA Drill\" left in stock");
      await expect(toast(page, /left in stock/)).toBeVisible();
      await expect(pay).toBeEnabled();
    } finally {
      const left = await db().collection("cart").where("userId", "==", "qa-customer").get();
      await Promise.all(left.docs.map((d) => d.ref.delete()));
    }
  });
});
