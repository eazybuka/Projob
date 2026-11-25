// J-16: the emails added on 18 Nov (released earnings: integration.test, where the release runs). Runs last in `test:ledger` (Firestore emulator); reads
// the queued mail (mail_queue), which processMailQueue would send.
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {bookingWhen, emailConsultationBooked} from "../src/shared/booking-emails.js";

const fft = functionsTest();
let db: Firestore;
// Queued rows are {label, value}; turned back into [label, value] here.
const mailFor = async (uid: string) => (await db.collection("mail_queue").where("userId", "==", uid).get()).docs.map((d) => {
  const e = d.data().email;
  return {...e, details: (e.details || []).map((r: {label: string; value: string}) => [r.label, r.value])};
});
const call = (fn: unknown, uid: string, data: object) => fft.wrap(fn as never)({data, auth: {uid, token: {}}} as never) as Promise<Record<string, unknown>>;

before(() => {
  db = getFirestore();
});
after(() => fft.cleanup());

describe("notification emails (J-16)", () => {
  it("reads a booking's date and time", () => {
    assert.equal(bookingWhen("2026-11-24", "10:00"), "Tuesday, 24 November 2026 at 10:00 (WAT)");
    assert.equal(bookingWhen("", ""), "To be confirmed");
  });

  it("a confirmed consultation emails the client and the expert, with the date and time", async () => {
    await emailConsultationBooked({userId: "ne_client", expertId: "ne_expert", requestId: "req1", clientName: "Ada", expertName: "Dr Bello",
      hours: 2, sessionType: "online", preferredDate: "2026-11-24", preferredTime: "10:00", totalAmount: 12000});
    const [client] = await mailFor("ne_client");
    const [expert] = await mailFor("ne_expert");
    assert.equal(client.subject, "Consultation confirmed: Tuesday, 24 November 2026 at 10:00 (WAT)");
    assert.deepEqual(client.details.find(([k]: string[]) => k === "Length"), ["Length", "2 hours"]);
    assert.equal(expert.subject, "New booking: Tuesday, 24 November 2026 at 10:00 (WAT)");
    assert.equal(expert.cta.app, "provider");
  });

  it("a paid marketplace order emails the seller", async () => {
    await db.collection("platform_settings").doc("marketplace").set({minOrderAmount: 0}, {merge: true}); // a ₦6,000 order
    await db.collection("users").doc("ne_buyer").set({firstName: "Uche", email: "uche@example.com", role: "client"});
    await db.collection("users").doc("ne_seller").set({firstName: "Bisi", email: "bisi@example.com", role: "provider"});
    await db.collection("wallets").doc("ne_buyer").set({userId: "ne_buyer", balance: 20000, totalSpending: 0});
    await db.collection("products").doc("ne_p").set({providerId: "ne_seller", providerName: "Bisi Tools", title: "Hammer", price: 3000, stock: 5, status: "active"});
    await call(fns.placeProductOrder, "ne_buyer", {
      items: [{productId: "ne_p", variantId: null, quantity: 2}], couponCode: null, deliveryOption: "pickup",
      shippingAddress: {fullName: "Uche", phone: "08000000000", street: "1 Rd", city: "Lagos", state: "Lagos"}, paymentMethod: "wallet",
    });
    const mail = (await mailFor("ne_seller")).find((m) => /^New paid order/.test(m.subject));
    assert.ok(mail, "seller email queued");
    assert.ok(mail.details.some(([k, v]: string[]) => k === "Order total" && v === "₦6,000"));
    assert.equal(mail.cta.app, "provider");
  });

  it("dispatching an order tells the buyer, without the delivery PIN", async () => {
    const before = fft.firestore.makeDocumentSnapshot({buyerId: "ne_buyer", providerName: "Bisi Tools", orderNumber: "PRD-1", paymentStatus: "escrow_held", deliveryStatus: "order_placed", deliveryPin: "4821", totalAmount: 6000}, "product_orders/ne_o");
    const afterSnap = fft.firestore.makeDocumentSnapshot({buyerId: "ne_buyer", providerName: "Bisi Tools", orderNumber: "PRD-1", paymentStatus: "escrow_held", deliveryStatus: "dispatched", deliveryPin: "4821", totalAmount: 6000,
      trackingInfo: {courierName: "GIG", trackingNumber: "GIG123", riderName: "Musa", riderPhone: "0801"}}, "product_orders/ne_o");
    await fft.wrap(fns.notifyBuyerOnDispatch as never)({data: fft.makeChange(before, afterSnap), params: {orderId: "ne_o"}} as never);
    const mail = (await mailFor("ne_buyer")).find((m) => /is on its way/.test(m.subject));
    assert.ok(mail, "buyer email queued");
    assert.ok(mail.details.some(([k, v]: string[]) => k === "Tracking number" && v === "GIG123"));
    assert.doesNotMatch(JSON.stringify(mail), /4821/);
    const notes = await db.collection("users").doc("ne_buyer").collection("notifications").where("type", "==", "marketplace_order_dispatched").get();
    assert.equal(notes.size, 1);
  });

});
