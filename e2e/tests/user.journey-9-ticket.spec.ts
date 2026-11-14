import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need, saveState } from "./state";

// J-06 (buyer): one General Admission ticket, paid by card (Paystack test mode).
test("J-06: the customer buys a ticket by card", async ({ page }) => {
  test.setTimeout(180_000);
  const eventId = need("eventId");
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/events/${eventId}`);
  // 5,000 + 5% fee 250 + 7.5% VAT 394, shown on the checkout button.
  await page.getByRole("button", { name: "Proceed to Checkout (₦5,644)" }).click();
  await page.waitForURL(/events\/checkout/);
  await page.getByPlaceholder("+234 801 234 5678").fill("08000000000");
  await page.getByRole("button", { name: "Pay ₦5,644 via Paystack" }).click();
  await page.waitForURL(/paystack/, { timeout: 60_000 });
  await expect(page.getByText("Test", { exact: true })).toBeVisible();
  await expect(page.getByText("NGN 5,644").first()).toBeVisible();
  await page.getByText("Success", { exact: true }).click();
  await page.getByRole("button", { name: "Pay NGN 5,644" }).click();
  await page.waitForURL(/localhost:5173/, { timeout: 90_000 });

  const tickets = await eventually(async () => {
    const snap = await db().collection("eventTickets").where("eventId", "==", eventId).where("userId", "==", "qa-customer").get();
    return snap.empty ? null : snap.docs;
  }, "the ticket issued", 90_000);
  expect(tickets).toHaveLength(1);
  const ticket = tickets[0].data();
  expect(ticket.status).toBe("valid");
  const order = (await db().collection("eventOrders").doc(String(ticket.orderId)).get()).data();
  expect(order?.grandTotal).toBe(5644);
  const tier = (await db().collection("events").doc(eventId).get()).data()?.ticketTiers?.[0];
  expect(tier?.remainingStock).toBe(99);
  saveState({ ticketId: tickets[0].id, ticketCode: String(ticket.ticketCode) });
  await page.screenshot({ path: "e2e/test-results/journey-9-ticket.png", fullPage: true });
});
