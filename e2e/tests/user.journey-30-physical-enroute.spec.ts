import { test, expect } from "@playwright/test";
import { eventually } from "./db";
import { saveState } from "./state";
import { bookInPerson, inAbuja, orderNow, slotIn } from "./consult";

// J-09 (customer + expert), in person: the customer books a physical consultation and pays by
// card, the expert sets off ("I'm On My Way"), and the customer cancels the trip. The expert is
// paid the transport the customer paid; the rest goes back to the customer's wallet (BUG-054).
// Booked about two hours ahead: inside the 3 h set-off window, and clear of an earlier run's hour.
test("J-09: in person, the customer cancels while the expert is on the way", async ({ browser }) => {
  test.setTimeout(8 * 60_000);
  const expertCtx = await browser.newContext({ ...inAbuja, baseURL: "http://localhost:5174" });
  const customerCtx = await browser.newContext({ ...inAbuja, baseURL: "http://localhost:5173" });
  const expert = await expertCtx.newPage();
  const customer = await customerCtx.newPage();
  const { orderId, order: o } = await bookInPerson(customer, expert, slotIn(110));
  saveState({ physicalOrderId: orderId });

  // The expert sets off.
  await expert.goto(`/bookings/consultations/${orderId}`);
  await expert.getByRole("button", { name: /I'm On My Way/ }).click();
  await eventually(async () => (await orderNow(orderId)).orderStatus === "provider_en_route" || null, "the expert en route");

  // The customer cancels the trip; the dialog shows the split before they confirm.
  await customer.goto(`/order/consultation/${orderId}`);
  await customer.getByRole("button", { name: "Cancel Trip" }).click();
  await expect(customer.getByRole("dialog").getByText(new RegExp(o.transportFee.toLocaleString("en-NG"))).first()).toBeVisible();
  await customer.getByPlaceholder(/why you need to cancel/).fill("QA test: plans changed.");
  await customer.getByRole("button", { name: "Confirm & Cancel" }).click();
  await expect(customer.getByText(/Transport allowance released to expert/)).toBeVisible({ timeout: 30_000 });
  const done = await eventually(async () => {
    const x = await orderNow(orderId);
    return x.subStatus === "cancelled_en_route_transport_paid" ? x : null;
  }, "the trip cancelled and settled");
  expect(done.orderStatus).toBe("refunded");
  expect(done.payoutAmount).toBe(o.transportFee);
  expect(done.refundAmount).toBe(o.totalAmount - o.transportFee);
  await customer.screenshot({ path: "e2e/test-results/journey-30-cancelled.png", fullPage: true });
  await expertCtx.close();
  await customerCtx.close();
});
