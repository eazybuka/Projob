import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need, saveState } from "./state";

// J-08 (customer): book the matched expert and pay by card. 1 hour at the expert's rate:
// fee + 7.5% VAT + 2.5% platform fee, all held in escrow.
// The session starts today, a few minutes from now, so journey 21 can join the call. With
// CONSULT_LATE=1 it books the hour after the on-time session instead (journey 22, the expert
// joins late; one QA expert can't hold two overlapping bookings).
// Times are Lagos time: the server reads the booked date and time as WAT.
test.use({ timezoneId: "Africa/Lagos" });

const late = process.env.CONSULT_LATE === "1";

/** The next 5-minute mark at least 4 minutes after `fromMs`, as WAT date and time. */
function slot(fromMs: number): { startMs: number; date: string; time: string } {
  const step = 5 * 60_000;
  const startMs = Math.ceil((fromMs + 4 * 60_000) / step) * step;
  const wat = new Date(startMs + 3_600_000).toISOString(); // UTC+1, no daylight saving
  return { startMs, date: wat.slice(0, 10), time: wat.slice(11, 16) };
}

test("J-08: the customer books and pays by card", async ({ page }) => {
  test.setTimeout(180_000);
  const requestId = need("consultRequestId");
  const from = late ? Number(need("consultStartMs")) + 3_600_000 - 4 * 60_000 : Date.now();
  const s = slot(from);
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/field-experts/match-result/${requestId}`);
  await page.getByRole("button", { name: /Book & Complete Payment/ }).click();
  await page.waitForURL(/book-consultation/);

  const nowWat = new Date(Date.now() + 3_600_000).toISOString();
  await page.getByRole("button", { name: /Select consultation date/ }).click();
  if (s.date.slice(0, 7) !== nowWat.slice(0, 7)) await page.getByRole("button", { name: /next/i }).first().click();
  await page.locator("[role=grid] button", { hasText: new RegExp(`^${Number(s.date.slice(8, 10))}$`) }).first().click();
  await page.locator("input[type=time]").fill(s.time);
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
    const q = await db().collection("orders").where("requestId", "==", requestId).get();
    return q.empty ? null : q.docs[0];
  }, "the consultation order", 90_000);
  const o = order.data();
  expect([o.userId, o.providerId ?? o.expertId, o.paymentStatus]).toEqual(["qa-customer", "qa-expert", expect.stringMatching(/escrow|held|paid/i)]);
  expect(o.totalAmount).toBe(Number(shown)); // what the page showed is what was charged
  expect(o.totalAmount).toBe(o.subtotal + o.vat + o.maintenanceFee);
  expect([o.preferredDate, o.preferredTime]).toEqual([s.date, s.time]);
  if (late) saveState({ consultLateOrderId: order.id, consultLateStartMs: String(s.startMs) });
  else saveState({ consultOrderId: order.id, consultStartMs: String(s.startMs) });
});
