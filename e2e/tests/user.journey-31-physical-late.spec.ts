import { test, expect } from "@playwright/test";
import { eventually } from "./db";
import { saveState } from "./state";
import { bookInPerson, inAbuja, orderNow, slotIn } from "./consult";

// J-09 (customer + expert), in person, late start: the expert sets off, arrives 15½ minutes after
// the booked start and starts the session with the doorstep code the customer reads out (here:
// read from the customer's screen). The customer keeps the scheduled end time (BUG-053: this
// choice used to fail every time), the expert marks the session complete, and it settles with
// 25% of the session price back to the customer and the expert paid 75% of the fee at the late
// rate plus the full transport (BUG-056). Takes about 25 minutes of real time.
test("J-09: in person, the expert starts late and the customer keeps the end time", async ({ browser }) => {
  // A few minutes ahead; LATE_START_IN_MIN moves it past a slot an earlier run left booked.
  const slot = slotIn(Number(process.env.LATE_START_IN_MIN) || 4);
  test.setTimeout(Math.max(0, slot.startMs - Date.now()) + 35 * 60_000);
  const expertCtx = await browser.newContext({ ...inAbuja, baseURL: "http://localhost:5174" });
  const customerCtx = await browser.newContext({ ...inAbuja, baseURL: "http://localhost:5173" });
  const expert = await expertCtx.newPage();
  const customer = await customerCtx.newPage();
  const { orderId, order: o } = await bookInPerson(customer, expert, slot);
  saveState({ physicalLateOrderId: orderId });

  await expert.goto(`/bookings/consultations/${orderId}`);
  await expert.getByRole("button", { name: /I'm On My Way/ }).click();
  await eventually(async () => (await orderNow(orderId)).orderStatus === "provider_en_route" || null, "the expert en route");

  // The customer's screen shows the 6-digit doorstep code (BUG-057: it used to say 4, and the
  // expert's box only took 4).
  await customer.goto(`/order/consultation/${orderId}`);
  await expect(customer.getByText(/Share this 6-digit code/)).toBeVisible({ timeout: 30_000 });
  const code = (await customer.getByText(/^\d{6}$/).first().innerText()).trim();

  // The expert arrives 15½ minutes late and enters it.
  const arriveAt = slot.startMs + 15.5 * 60_000;
  if (arriveAt > Date.now()) await expert.waitForTimeout(arriveAt - Date.now());
  await expert.goto(`/bookings/consultations/${orderId}`);
  await expert.getByRole("button", { name: /Start Session \(Doorstep Code\)/ }).click();
  await expert.getByPlaceholder("••••••").fill(code);
  await expert.getByRole("button", { name: "Verify & Begin Consultation" }).click();
  const started = await eventually(async () => {
    const x = await orderNow(orderId);
    return x.orderStatus === "service_started" ? x : null;
  }, "the session started");
  expect([started.providerArrivedLate, started.extensionChoicePending]).toEqual([true, true]);
  expect(started.lateMinutes).toBeGreaterThanOrEqual(15);

  // The customer keeps the scheduled end (25% of the session back, transport excluded).
  const expectedRefund = Math.round((o.totalAmount - o.transportFee) * 0.25);
  await customer.reload();
  await expect(customer.getByText(new RegExp(expectedRefund.toLocaleString("en-NG"))).first()).toBeVisible({ timeout: 30_000 });
  await customer.screenshot({ path: "e2e/test-results/journey-31-late-choice.png", fullPage: true });
  await customer.getByRole("button", { name: /Keep Scheduled End/ }).click();
  await eventually(async () => (await orderNow(orderId)).extensionAccepted === false || null, "the customer's answer");

  // The expert finishes; it settles as a late session.
  await expert.reload();
  await expert.getByRole("button", { name: /Mark Consultation Complete/ }).click();
  const done = await eventually(async () => {
    const x = await orderNow(orderId);
    return x.subStatus === "provider_late_25_refund" ? x : null;
  }, "the late settlement", 60_000);
  expect(done.refundAmount).toBe(expectedRefund);
  expect(done.payoutAmount).toBe(Math.round(o.subtotal * 0.75 * 0.8) + o.transportFee);
  expect(done.refundAmount + done.payoutAmount).toBeLessThanOrEqual(o.totalAmount);
  await customer.reload();
  await customer.screenshot({ path: "e2e/test-results/journey-31-settled.png", fullPage: true });
  await expertCtx.close();
  await customerCtx.close();
});
