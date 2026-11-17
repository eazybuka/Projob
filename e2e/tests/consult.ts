// Shared steps for the in-person consultation journeys (J-09): the customer asks for an
// in-person session, the QA expert accepts it, and the customer books a slot and pays by card.
import { expect, type Page } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";

export const FIELD_ID = "7inDo5RbNFjQoDtgDqiy"; // hairstyle
export const ABUJA = { latitude: 9.0765, longitude: 7.3986 };
/** Context options: Lagos time, and the same GPS position for both sides (physical requests
 *  only reach nearby experts; the provider app saves the expert's position on sign-in). */
export const inAbuja = { timezoneId: "Africa/Lagos", geolocation: ABUJA, permissions: ["geolocation"] };

/** The next 5-minute mark at least `minutes` from now, as epoch ms and WAT date/time strings. */
export function slotIn(minutes: number) {
  const step = 5 * 60_000;
  const startMs = Math.ceil((Date.now() + minutes * 60_000) / step) * step;
  const wat = new Date(startMs + 3_600_000).toISOString(); // UTC+1, no daylight saving
  return { startMs, date: wat.slice(0, 10), time: wat.slice(11, 16) };
}

/**
 * Sign both in, request an in-person session, have the QA expert accept it, then book `slot`
 * and pay by Paystack test card. Returns the order id and the order as booked.
 */
export async function bookInPerson(customer: Page, expert: Page, slot: { date: string; time: string }) {
  await signIn(expert, "qa-expert", "/");
  await expert.waitForURL(/dashboard|field-experts/);
  await eventually(async () => {
    const l = (await db().collection("users").doc("qa-expert").get()).data()?.location;
    return l && Math.abs((l.latitude ?? l._latitude) - ABUJA.latitude) < 0.01 ? l : null;
  }, "the expert's position saved", 60_000);

  await signIn(customer, "qa-customer");
  await customer.waitForURL(/dashboard/);
  await customer.goto(`/field-experts/${FIELD_ID}`);
  await customer.getByRole("button", { name: /Match Me Now/ }).click();
  await customer.getByPlaceholder(/Need architectural review/).fill("QA test in-person consultation. Not a real request, please ignore.");
  await customer.getByRole("button", { name: /Continue/ }).click();
  await customer.getByRole("button", { name: "Beginner", exact: true }).click();
  await customer.getByRole("button", { name: /Continue/ }).click();
  await customer.getByRole("button", { name: /Physical In-Person/ }).click();
  await customer.getByRole("button", { name: /Find Verified Expert/ }).click();
  await customer.waitForURL(/match-result\//, { timeout: 60_000 });
  const requestId = customer.url().split("/match-result/")[1].split(/[?#]/)[0];

  // The expert accepts within the minute.
  await eventually(async () => {
    const d = await db().doc(`users/qa-expert/incomingConsultations/${requestId}`).get();
    return d.exists && d.data()?.status === "pending" ? d : null;
  }, "the in-person offer to the QA expert", 50_000);
  await expert.goto("/field-experts");
  const card = expert.getByText("QA Customer").first().locator("xpath=ancestor::*[.//button[normalize-space()='Accept Request']][1]");
  await card.getByRole("button", { name: "Accept Request" }).click();
  await eventually(async () => (await db().collection("consultationRequests").doc(requestId).get()).data()?.acceptedBy === "qa-expert" || null, "the request accepted");

  // Book the slot and pay by card.
  await customer.goto(`/field-experts/match-result/${requestId}`);
  await customer.getByRole("button", { name: /Book & Complete Payment/ }).click();
  await customer.waitForURL(/book-consultation/);
  const nowWat = new Date(Date.now() + 3_600_000).toISOString();
  await customer.getByRole("button", { name: /Select consultation date/ }).click();
  if (slot.date.slice(0, 7) !== nowWat.slice(0, 7)) await customer.getByRole("button", { name: /next/i }).first().click();
  await customer.locator("[role=grid] button", { hasText: new RegExp(`^${Number(slot.date.slice(8, 10))}$`) }).first().click();
  await customer.locator("input[type=time]").fill(slot.time);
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
  const order = orderDoc.data();
  expect([order.sessionType, order.preferredDate, order.preferredTime, order.orderStatus]).toEqual(["physical", slot.date, slot.time, "confirmed"]);
  expect(order.transportFee).toBeGreaterThan(0);
  return { orderId: orderDoc.id, order };
}

/** The order as it is now. */
export const orderNow = async (orderId: string) => (await db().collection("orders").doc(orderId).get()).data()!;
