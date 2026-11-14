import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-04: top up the wallet by card (Paystack test mode), then pay for a product from the wallet.
test.describe.serial("wallet", () => {
  const walletOf = async () => Number((await db().collection("wallets").doc("qa-customer").get()).data()?.balance) || 0;

  test("J-04: top up ₦10,000 by card", async ({ page }) => {
    test.setTimeout(180_000);
    const before = await walletOf();
    await signIn(page, "qa-customer");
    await page.waitForURL(/dashboard/);
    await page.goto("/wallet");
    await page.getByRole("button", { name: "Top Up" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Top Up EazyBuka Wallet" });
    await dialog.getByRole("button", { name: "₦10,000" }).click();
    await dialog.getByRole("button", { name: "Proceed to Pay ₦10,000" }).click();
    await page.waitForURL(/paystack/, { timeout: 60_000 });
    await expect(page.getByText("Test", { exact: true })).toBeVisible();
    await expect(page.getByText("NGN 10,000").first()).toBeVisible();
    await page.getByText("Success", { exact: true }).click();
    await page.getByRole("button", { name: "Pay NGN 10,000" }).click();
    await page.waitForURL(/localhost:5173/, { timeout: 90_000 });

    const after = await eventually(async () => {
      const b = await walletOf();
      return b >= before + 10_000 ? b : null;
    }, "the wallet credited", 90_000);
    expect(after - before).toBe(10_000); // credited once, even though both the webhook and the redirect confirm it
    await page.waitForTimeout(5000);
    expect((await walletOf()) - before).toBe(10_000);
    await page.screenshot({ path: "e2e/test-results/journey-6-topped-up.png", fullPage: true });
  });

  test("J-04: pay for a product from the wallet", async ({ page }) => {
    const productId = need("productId");
    const cart = await db().collection("cart").where("userId", "==", "qa-customer").get();
    await Promise.all(cart.docs.map((d) => d.ref.delete()));
    const before = await walletOf();
    await signIn(page, "qa-customer");
    await page.waitForURL(/dashboard/);
    await page.goto(`/marketplace/product/${productId}`);
    await page.getByRole("button", { name: "Buy Now" }).click();
    await page.waitForURL(/\/cart/);
    await page.getByRole("button", { name: /Checkout Marketplace Products/ }).click();
    await page.waitForURL(/marketplace\/checkout/);
    await page.getByRole("button", { name: /Local Pickup/ }).click();
    await page.getByPlaceholder("Your full name").fill("QA Customer");
    await page.getByPlaceholder("e.g. 08012345678").fill("08000000000");
    await page.getByRole("radio", { name: /EazyBuka Wallet/ }).check();
    await page.getByRole("button", { name: /Pay ₦5,000/ }).click();

    const order = await eventually(async () => {
      const snap = await db().collection("product_orders").where("buyerId", "==", "qa-customer").where("paymentMethod", "==", "wallet").get();
      const latest = snap.docs.sort((a, b) => (b.data().createdAt?.toMillis?.() ?? 0) - (a.data().createdAt?.toMillis?.() ?? 0))[0];
      return latest && Date.now() - (latest.data().createdAt?.toMillis?.() ?? 0) < 120_000 ? latest.data() : null;
    }, "the wallet-paid order");
    expect([order.paymentStatus, order.totalAmount]).toEqual(["escrow_held", 5000]);
    expect(before - (await walletOf())).toBe(5000);
    await expect(page.getByText("Escrow Held")).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: "e2e/test-results/journey-6-paid-by-wallet.png", fullPage: true });
  });
});
