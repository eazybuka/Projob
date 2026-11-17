import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-08 (customer): after the sessions end. The settlement sweep (every 15 minutes on production,
// from 10 minutes after the booked hour) completes them; then the customer approves and reviews.
// Run after journey 21 (on time) and journey 22 (expert late). Each test waits for the sweep.
test.use({ timezoneId: "Africa/Lagos" });

const order = async (id: string) => (await db().collection("orders").doc(id).get()).data() ?? {};

test("J-08: on time: the session completes, the customer approves and reviews", async ({ page }) => {
  test.setTimeout(40 * 60_000);
  const orderId = need("consultOrderId");
  const done = await eventually(async () => {
    const o = await order(orderId);
    return o.orderStatus === "completed" ? o : null;
  }, "the sweep to complete the session", 35 * 60_000);
  expect(done.autoCompleted).toBe(true);
  expect(done.escrowSettled ?? false).toBe(false); // the money waits for the customer

  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/order/consultation/${orderId}`);
  await page.getByRole("button", { name: "Approve Consultation" }).click();
  await expect(page.getByText(/Consultation approved/)).toBeVisible({ timeout: 30_000 });
  const approved = await eventually(async () => {
    const o = await order(orderId);
    return o.orderStatus === "approved" && o.escrowSettled ? o : null;
  }, "the approval and payout");
  // The expert gets 85% of the fee (no transport online), held 48 hours; EazyBuka keeps the rest.
  expect(approved.payoutAmount).toBe(Math.round(approved.subtotal * 0.85));

  // Review: both ratings, a comment, once.
  await page.reload();
  const stars = page.getByRole("button", { name: "Rate 5 stars" });
  await stars.nth(0).click();
  await stars.nth(1).click();
  await page.getByPlaceholder(/Add a comment/).fill("QA test review. Clear advice, on time.");
  await page.getByRole("button", { name: /Submit review/ }).click();
  await expect(page.getByText(/Thanks for reviewing/)).toBeVisible({ timeout: 30_000 });
  const reviewed = await eventually(async () => {
    const o = await order(orderId);
    return o.rating != null ? o : null;
  }, "the review saved");
  expect(reviewed.rating).toBe(5);
  await page.reload();
  await expect(page.getByRole("button", { name: /Submit review/ })).toHaveCount(0);
  await page.screenshot({ path: "e2e/test-results/journey-23-reviewed.png", fullPage: true });
});

test("J-08: expert late, customer kept the end time: 25% back to the wallet", async ({ page }) => {
  test.setTimeout(80 * 60_000);
  const orderId = need("consultLateOrderId");
  const o = await eventually(async () => {
    const x = await order(orderId);
    return x.subStatus === "provider_late_25_refund" ? x : null;
  }, "the sweep to settle the late session", 75 * 60_000);
  // 25% of the whole charge back; the expert is paid for the remaining 75% of the fee at 80%
  // (the late rate, 5 points above the normal 15%); EazyBuka keeps the rest, VAT included.
  expect(o.refundAmount).toBe(Math.round(o.totalAmount * 0.25));
  expect(o.payoutAmount).toBe(Math.round(o.subtotal * 0.75 * 0.8));
  expect([o.escrowSettled, o.escrowRefunded, o.orderStatus]).toEqual([true, true, "completed"]);

  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/order/consultation/${orderId}`);
  await expect(page.getByText("25% Refund Credited to Your Wallet")).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "e2e/test-results/journey-23-late-refund.png", fullPage: true });
});
