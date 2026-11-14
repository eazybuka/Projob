import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need, saveState } from "./state";

// J-08 (customer): book the matched expert 3 days ahead and pay by card. 1 hour at the
// expert's rate: fee + 7.5% VAT + 2.5% platform fee, all held in escrow.
test("J-08: the customer books and pays by card", async ({ page }) => {
  test.setTimeout(180_000);
  const requestId = need("consultRequestId");
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/field-experts/match-result/${requestId}`);
  await page.getByRole("button", { name: /Book & Complete Payment/ }).click();
  await page.waitForURL(/book-consultation/);

  const day = new Date(Date.now() + 3 * 86_400_000);
  await page.getByRole("button", { name: /Select consultation date/ }).click();
  if (day.getMonth() !== new Date().getMonth()) await page.getByRole("button", { name: /next/i }).first().click();
  await page.locator("[role=grid] button", { hasText: new RegExp(`^${day.getDate()}$`) }).first().click();
  await page.locator("input[type=time]").fill("15:00");
  await page.getByPlaceholder("e.g. 08012345678").fill("08012345678"); // required; the QA customer has no saved phone
  await page.getByText("Paystack", { exact: false }).first().click();
  await page.screenshot({ path: "e2e/test-results/journey-20-summary.png", fullPage: true });
  const shown = (await page.getByText("Total Amount").locator("xpath=..").innerText()).replace(/[^0-9]/g, "");
  await page.getByRole("button", { name: /Proceed to Paystack Payment/ }).click();
  await page.waitForURL(/paystack/, { timeout: 60_000 });
  await page.getByText("Success", { exact: true }).click();
  await page.getByRole("button", { name: /^Pay NGN/ }).click();
  await page.waitForURL(/localhost:5173/, { timeout: 90_000 });

  const order = await eventually(async () => {
    const s = await db().collection("orders").where("requestId", "==", requestId).get();
    return s.empty ? null : s.docs[0];
  }, "the consultation order", 90_000);
  const o = order.data();
  expect([o.userId, o.providerId ?? o.expertId, o.paymentStatus]).toEqual(["qa-customer", "qa-expert", expect.stringMatching(/escrow|held|paid/i)]);
  expect(o.totalAmount).toBe(Number(shown)); // what the page showed is what was charged
  expect(o.totalAmount).toBe(o.subtotal + o.vat + o.maintenanceFee);
  saveState({ consultOrderId: order.id });
});
