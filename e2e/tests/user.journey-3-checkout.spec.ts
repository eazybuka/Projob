import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need, saveState } from "./state";

// J-03 / PR-14: the buyer arrives through the promoter's share link, buys the QA product
// with the promoter code applied, and pays by card (Paystack test mode).
test("J-03: buy through a share link and pay by card", async ({ page }) => {
  test.setTimeout(240_000);
  const productId = need("productId");
  const code = need("promoCode");
  // Start from an empty cart (QA customer's own lines only).
  const cart = await db().collection("cart").where("userId", "==", "qa-customer").get();
  await Promise.all(cart.docs.map((d) => d.ref.delete()));

  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/marketplace?ref=${code}`); // the promoter's share link
  await page.goto(`/marketplace/product/${productId}`);
  await page.getByRole("button", { name: "Buy Now" }).click();
  await page.waitForURL(/\/cart/);
  await page.getByRole("button", { name: /Checkout Marketplace Products/ }).click();
  await page.waitForURL(/marketplace\/checkout/);

  await page.getByRole("button", { name: /Local Pickup/ }).click();
  await page.getByPlaceholder("Your full name").fill("QA Customer");
  await page.getByPlaceholder("e.g. 08012345678").fill("08000000000");
  await page.getByRole("radio", { name: /Debit Card \/ Bank Transfer/ }).check();

  // The share-link code is applied at checkout: 5% off ₦5,000.
  const promo = page.getByPlaceholder("Promo code");
  if ((await promo.inputValue()) !== code) {
    await promo.fill(code);
    await page.getByRole("button", { name: "Apply" }).click();
  }
  await expect(page.getByText(/4,750/).first()).toBeVisible();
  await page.screenshot({ path: "e2e/test-results/journey-3-checkout.png", fullPage: true });

  await page.getByRole("button", { name: /Pay ₦4,750/ }).click();
  await page.waitForURL(/paystack/, { timeout: 60_000 });
  await expect(page.getByText("Test", { exact: true })).toBeVisible(); // Paystack test mode, never live
  await expect(page.getByText("NGN 4,750").first()).toBeVisible();
  await page.screenshot({ path: "e2e/test-results/journey-3-paystack.png" });
  await page.getByText("Success", { exact: true }).click();
  await page.getByRole("button", { name: "Pay NGN 4,750" }).click();
  // Paystack sends the buyer back to the app, which confirms the payment with the server.
  await page.waitForURL(/localhost:5173/, { timeout: 90_000 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: "e2e/test-results/journey-3-after-payment.png", fullPage: true });

  const order = await eventually(async () => {
    const snap = await db().collection("product_orders").where("buyerId", "==", "qa-customer").where("couponCode", "==", code).get();
    const latest = snap.docs.sort((a, b) => (b.data().createdAt?.toMillis?.() ?? 0) - (a.data().createdAt?.toMillis?.() ?? 0))[0];
    return latest?.data().paymentStatus === "escrow_held" ? latest : null;
  }, "the order paid into escrow", 90_000);
  const o = order.data();
  expect([o.totalAmount, o.promoterId, o.commissionAmount]).toEqual([4750, "qa-promoter", 475]);
  const attribution = (await db().collection("promo_attributions").doc(order.id).get()).data();
  expect([attribution?.status, attribution?.commissionAmount]).toEqual(["pending", 475]);
  const reference = String(o.paymentReference);
  const payment = (await db().collection("payments").doc(reference).get()).data();
  expect(payment?.amountKobo ?? Math.round(Number(payment?.amount) * 100)).toBe(475_000);
  // The webhook reaches production and is processed (not just the browser redirect). It is
  // stored as "received" and processed a few seconds later, so wait for a final status.
  const event = await eventually(async () => {
    const snap = await db().collection("paystack_events").where("reference", "==", reference).get();
    const e = snap.empty ? null : snap.docs[0].data();
    return e && e.status !== "received" ? e : null;
  }, "the Paystack webhook event processed", 90_000);
  expect(["processed", "duplicate", "ignored"]).toContain(event.status);
  // What the buyer sees: the order page, escrow held, with their delivery PIN.
  await expect(page).toHaveURL(new RegExp(order.id), { timeout: 60_000 });
  await expect(page.getByText("Escrow Held")).toBeVisible();
  await expect(page.getByText(/Delivery Confirmation PIN/)).toBeVisible();
  await page.screenshot({ path: "e2e/test-results/journey-3-payment-successful.png", fullPage: true });
  saveState({ orderId: order.id, paymentReference: reference });
});
