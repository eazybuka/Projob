import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-07 (organiser): cancels the paid event journeys 7–9 set up (one card ticket sold). Every
// buyer is refunded in full to their card through Paystack (test mode), tickets are void, and
// the organiser is never paid for it. The 15-minute sweep finishes refunds Paystack hasn't
// confirmed yet, so the last check allows for that.
test("J-07: the organiser cancels a paid event and the buyer is refunded to their card", async ({ page }) => {
  test.setTimeout(50 * 60_000);
  const eventId = need("eventId");
  const ticketId = need("ticketId");
  const orderId = String((await db().collection("eventTickets").doc(ticketId).get()).data()?.orderId);
  const before = (await db().collection("eventOrders").doc(orderId).get()).data()!;
  expect([before.paymentStatus, before.refundStatus ?? null]).toEqual([expect.stringMatching(/paid|success/i), null]);

  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  await page.goto(`/events/event-details/${eventId}`);
  // The reason box is a browser prompt.
  page.once("dialog", (d) => d.accept("QA test: venue unavailable."));
  await page.getByRole("button", { name: "Cancel Event" }).click();
  await expect(page.getByText(/Event cancelled\. Refunding 1 order/)).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: "e2e/test-results/journey-24-cancelled.png", fullPage: true });

  const event = (await db().collection("events").doc(eventId).get()).data()!;
  expect(event.status).toBe("cancelled");
  expect((await db().collection("eventTickets").doc(ticketId).get()).data()?.status).toBe("cancelled");

  // Full refund to the card: started with Paystack straight away, confirmed by Paystack later.
  const started = await eventually(async () => {
    const o = (await db().collection("eventOrders").doc(orderId).get()).data()!;
    return ["processing", "refunded"].includes(o.refundStatus) ? o : null;
  }, "the card refund started");
  if (started.refundAmountKobo != null) expect(started.refundAmountKobo).toBe(before.grandTotal * 100);
  const refunded = await eventually(async () => {
    const o = (await db().collection("eventOrders").doc(orderId).get()).data()!;
    return o.refundStatus === "refunded" || o.refundStatus === "refund_error" ? o : null;
  }, "Paystack to confirm the refund", 45 * 60_000); // took 24 minutes in test mode (2026-11-14)
  expect(refunded.refundStatus).toBe("refunded");
  expect(refunded.paymentStatus).toBe("refunded");
  expect(refunded.payoutStatus).not.toBe("settled"); // the organiser is never paid

  // Cancelling is final: the button is gone.
  await page.reload();
  await expect(page.getByRole("button", { name: "Cancel Event" })).toHaveCount(0);
});
