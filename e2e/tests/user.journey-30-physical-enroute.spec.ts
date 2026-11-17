import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { saveState } from "./state";

// J-09 (customer + expert), in person: the customer books a physical consultation and pays by
// card, the expert sets off ("I'm On My Way"), and the customer cancels the trip. The expert is
// paid the transport allowance and the rest goes back to the customer's wallet.
// Physical requests only reach experts near the customer, so both browsers share a GPS position
// (Abuja, also the app's fallback); the provider app saves the expert's on sign-in.
// Times are Lagos time. The session is booked about two hours ahead (experts may set off from 3 h
// before), so it doesn't collide with the QA expert's online bookings.
const FIELD_ID = "7inDo5RbNFjQoDtgDqiy"; // hairstyle
const ABUJA = { latitude: 9.0765, longitude: 7.3986 };
const place = { timezoneId: "Africa/Lagos", geolocation: ABUJA, permissions: ["geolocation"] };

test("J-09: in person, the customer cancels while the expert is on the way", async ({ browser }) => {
  test.setTimeout(8 * 60_000);
  const expertCtx = await browser.newContext({ ...place, baseURL: "http://localhost:5174" });
  const customerCtx = await browser.newContext({ ...place, baseURL: "http://localhost:5173" });
  const expert = await expertCtx.newPage();
  const customer = await customerCtx.newPage();

  // The expert signs in; the app saves their position.
  await signIn(expert, "qa-expert", "/");
  await expert.waitForURL(/dashboard|field-experts/);
  await eventually(async () => {
    const l = (await db().collection("users").doc("qa-expert").get()).data()?.location;
    return l && Math.abs((l.latitude ?? l._latitude) - ABUJA.latitude) < 0.01 ? l : null;
  }, "the expert's position saved", 60_000);

  // The customer asks for an in-person session.
  await signIn(customer, "qa-customer");
  await customer.waitForURL(/dashboard/);
  await customer.goto(`/field-experts/${FIELD_ID}`);
  await customer.getByRole("button", { name: /Match Me Now/ }).click();
  await customer.getByPlaceholder(/Need architectural review/).fill("QA test in-person consultation. Not a real request, please ignore.");
  await customer.getByRole("button", { name: /Continue/ }).click();
  await customer.getByRole("button", { name: "Beginner", exact: true }).click();
  await customer.getByRole("button", { name: /Continue/ }).click();
  await customer.getByRole("button", { name: /Physical In-Person/ }).click();
  const startedAt = Date.now();
  await customer.getByRole("button", { name: /Find Verified Expert/ }).click();
  await customer.waitForURL(/match-result\//, { timeout: 60_000 });
  const requestId = customer.url().split("/match-result/")[1].split(/[?#]/)[0];

  // The expert accepts within the minute.
  await eventually(async () => {
    const d = await db().doc(`users/qa-expert/incomingConsultations/${requestId}`).get();
    return d.exists && d.data()?.status === "pending" && startedAt > 0 ? d : null;
  }, "the in-person offer to the QA expert", 50_000);
  await expert.goto("/field-experts");
  const card = expert.getByText("QA Customer").first().locator("xpath=ancestor::*[.//button[normalize-space()='Accept Request']][1]");
  await card.getByRole("button", { name: "Accept Request" }).click();
  await eventually(async () => (await db().collection("consultationRequests").doc(requestId).get()).data()?.acceptedBy === "qa-expert" || null, "the request accepted");

  // The customer books and pays by card.
  const step = 5 * 60_000;
  // ~1h50 ahead: inside the 3 h set-off window, and clear of the hour after an earlier run.
  const startMs = Math.ceil((Date.now() + 110 * 60_000) / step) * step;
  const wat = new Date(startMs + 3_600_000).toISOString();
  const [date, time] = [wat.slice(0, 10), wat.slice(11, 16)];
  await customer.goto(`/field-experts/match-result/${requestId}`);
  await customer.getByRole("button", { name: /Book & Complete Payment/ }).click();
  await customer.waitForURL(/book-consultation/);
  await customer.getByRole("button", { name: /Select consultation date/ }).click();
  await customer.locator("[role=grid] button", { hasText: new RegExp(`^${Number(date.slice(8, 10))}$`) }).first().click();
  await customer.locator("input[type=time]").fill(time);
  await customer.getByRole("button", { name: /Physical In-Person/ }).click();
  await customer.getByPlaceholder(/exact street address/).fill("QA test address, 1 Test Street, Wuse, Abuja");
  await customer.getByPlaceholder("e.g. 08012345678").fill("08012345678");
  await customer.getByText("Paystack", { exact: false }).first().click();
  await customer.getByRole("button", { name: /Proceed to Paystack Payment/ }).click();
  await customer.waitForURL(/paystack/, { timeout: 60_000 });
  await customer.getByText("Success", { exact: true }).click();
  await customer.getByRole("button", { name: /^Pay NGN/ }).click();
  await customer.waitForURL(/localhost:5173/, { timeout: 90_000 });
  const orderDoc = await eventually(async () => {
    const q = await db().collection("orders").where("requestId", "==", requestId).get();
    return q.empty ? null : q.docs[0];
  }, "the in-person order", 90_000);
  const orderId = orderDoc.id;
  const o = orderDoc.data();
  expect([o.sessionType, o.preferredDate, o.preferredTime, o.orderStatus]).toEqual(["physical", date, time, "confirmed"]);
  expect(o.transportFee).toBeGreaterThan(0);
  saveState({ physicalOrderId: orderId });

  // The expert sets off.
  await expert.goto(`/bookings/consultations/${orderId}`);
  await expert.getByRole("button", { name: /I'm On My Way/ }).click();
  await eventually(async () => (await db().collection("orders").doc(orderId).get()).data()?.orderStatus === "provider_en_route" || null, "the expert en route");

  // The customer cancels the trip: transport to the expert, the rest to the customer's wallet.
  await customer.goto(`/order/consultation/${orderId}`);
  await customer.getByRole("button", { name: "Cancel Trip" }).click();
  await customer.getByPlaceholder(/why you need to cancel/).fill("QA test: plans changed.");
  await customer.getByRole("button", { name: "Confirm & Cancel" }).click();
  await expect(customer.getByText(/Transport allowance released to expert/)).toBeVisible({ timeout: 30_000 });
  const done = await eventually(async () => {
    const x = (await db().collection("orders").doc(orderId).get()).data()!;
    return x.subStatus === "cancelled_en_route_transport_paid" ? x : null;
  }, "the trip cancelled and settled");
  expect(done.orderStatus).toBe("refunded");
  expect(done.payoutAmount).toBe(o.transportFee);
  expect(done.refundAmount).toBe(o.totalAmount - o.transportFee);
  await customer.screenshot({ path: "e2e/test-results/journey-30-cancelled.png", fullPage: true });
  await expertCtx.close();
  await customerCtx.close();
});
