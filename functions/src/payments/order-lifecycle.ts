// =============================================================================
// ORDER LIFECYCLE: server-owned order steps (spec 0009, Phase 2 item 9)
//
// Sellers and buyers move a marketplace order only through these callables;
// firestore.rules no longer lets either write deliveryStatus. Each step checks
// who may take it from which state, writes history[] ({status, by, note, at}),
// sets the next deadline (order-rules.ts) and tells the other side.
//
//   seller  acceptProductOrder        order_placed → confirmed (shipBy from handling days)
//           declineProductOrder       order_placed → cancelled + refund ("out of stock" zeroes stock)
//           markOrderDispatched       confirmed → dispatched (also edits tracking once dispatched;
//                                     shipping answers a pending cancellation request: refused)
//           markReadyForPickup        confirmed → ready_for_pickup (pickup orders)
//           markOrderDeliveryClaimed  dispatched → delivery_claimed (72h to confirm or dispute)
//           recordFailedDelivery      dispatched: a failed attempt; the last one cancels, seller keeps the delivery fee
//           respondToCancellation     approve a buyer's request → cancelled + refund
//   buyer   cancelProductOrder        before acceptance, or after shipBy: instant cancel + refund
//           requestOrderCancellation  after acceptance: ask the seller (silence for 24h approves)
//           openProductOrderDispute   freezes the order for support (replaces the direct write)
//   admin   adminExtendOrderDeadline, listStuckOrders (force cancel/complete: adminSettleProductOrder)
//
// The deadlines are enforced by advanceProductOrders (order-scheduler.ts). After
// delivery, the returns window's steps live in order-returns.ts.
// =============================================================================

import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {naira, sendUserEmail} from "../shared/email.js";
import {guardMoneyCall, verifyAdminAuth} from "./guards.js";
import {raiseAlert} from "./alerts.js";
import {startProductCardRefund} from "./marketplace-card-refunds.js";
import {OrderActor, UndeliveredRefund, historyEntry, refundUndeliveredOrder} from "./order-refunds.js";
import {
  BUYER_CANCEL_REASONS, DAY, DECLINE_REASONS, DeclineReason, HOUR, OPEN_STATUSES, OrderSettings, acceptedDeadlines, asFields,
  buyerCancelMode, claimedDeadlines, dispatchedDeadlines, handlingDaysFor, loadOrderSettings, pickupDeadlines,
} from "./order-rules.js";
import {RETURN_DEADLINE, RETURN_STATUSES} from "./return-rules.js";

const db = () => admin.firestore();
const ORDERS = "product_orders";
export const CALLABLE = {region: "us-central1", cors: true, secrets: ["PAYSTACK_SECRET_KEY"]};

/**
 * @param {unknown} v A Firestore Timestamp (or nothing).
 * @return {number | null} Milliseconds.
 */
export function ms(v: unknown): number | null {
  const t = v as {toMillis?: () => number} | null | undefined;
  return t && typeof t.toMillis === "function" ? t.toMillis() : null;
}

/**
 * @param {number} at A time.
 * @return {string} "Thu 26 Nov, 2:00 pm" in Lagos.
 */
export function when(at: number): string {
  return new Date(at).toLocaleString("en-NG", {
    weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos",
  });
}

/**
 * @param {FirebaseFirestore.DocumentData} order The order.
 * @param {string} id Its id.
 * @return {string} Its number for people.
 */
export function labelOf(order: FirebaseFirestore.DocumentData, id: string): string {
  return String(order.orderNumber || id.slice(-6).toUpperCase());
}

/**
 * Tell someone about their order (in the app and by push). Never throws.
 * @param {string} uid Who.
 * @param {string} orderId The order.
 * @param {string} title The heading.
 * @param {string} body The message.
 * @param {"buyer" | "seller"} side Whose app the link opens.
 * @param {string} type The notification type.
 */
export async function tell(uid: string, orderId: string, title: string, body: string, side: "buyer" | "seller", type: string): Promise<void> {
  await sendInAppNotificationAndPush(uid, {
    title, body, category: "order", type,
    link: side === "buyer" ? `/order/product/${orderId}` : "/marketplace/orders",
    data: {type, orderId},
  }).catch((e) => logger.warn(`Order notice ${type} for ${orderId} failed:`, e));
}

/**
 * Where a refund went, for the buyer.
 * @param {UndeliveredRefund} r The refund.
 * @return {string} "is back in your wallet" or "is on its way back to your card".
 */
export function refundWords(r: UndeliveredRefund): string {
  return r.to === "card" ? "is on its way back to your card (your bank may take a few days to show it)" : "is back in your EazyBuka wallet";
}

/**
 * After a refund commits: send a card refund to Paystack now (the sweep retries).
 * @param {string} orderId The order.
 * @param {UndeliveredRefund | null} r The refund.
 */
export async function startCardRefundIfAny(orderId: string, r: UndeliveredRefund | null): Promise<void> {
  if (r && !r.skipped && r.to === "card" && r.amount > 0) {
    await startProductCardRefund(db(), orderId).catch((e) => logger.warn(`Card refund for ${orderId} will be retried:`, e));
  }
}

/**
 * Tell both sides an order was cancelled and refunded.
 * @param {string} orderId The order.
 * @param {UndeliveredRefund | null} r The refund.
 * @param {string} buyerWhy Why, for the buyer: "The seller didn't confirm in time".
 * @param {string} sellerWhy Why, for the seller.
 */
export async function tellCancelled(orderId: string, r: UndeliveredRefund | null, buyerWhy: string, sellerWhy: string): Promise<void> {
  if (!r || r.skipped || !r.order) return;
  const o = r.order;
  const label = labelOf(o, orderId);
  const credit = Number(o.creditAmount) || 0;
  const money = r.amount > 0 ? `Your ${naira(r.amount)} ${refundWords(r)}.` : "";
  const creditLine = credit > 0 ? ` The ${naira(credit)} EazyBuka credit you used is back too.` : "";
  await tell(String(o.buyerId), orderId, `Order #${label} cancelled`, `${buyerWhy}. ${money}${creditLine}`.trim(), "buyer", "marketplace_order_cancelled");
  await sendUserEmail(String(o.buyerId), {
    subject: `Order #${label} was cancelled and refunded`,
    title: "Your order was cancelled",
    emoji: "",
    paragraphs: [`${buyerWhy}.`, ...(money ? [money] : []), ...(creditLine ? [creditLine.trim()] : [])],
    details: [["Order", `#${label}`], ["Seller", String(o.providerName || "Seller")], ...(r.amount > 0 ? [["Refund", naira(r.amount)] as [string, string]] : [])],
    cta: {label: "View the order", path: `/order/product/${orderId}`, app: "user"},
  });
  await tell(String(o.providerId), orderId, `Order #${label} cancelled`,
    sellerWhy + (r.keptFee > 0 ? ` You keep the ${naira(r.keptFee)} delivery fee.` : ""), "seller", "marketplace_order_cancelled");
}

/**
 * Run one order step in a transaction: read the order, let `step` check it and
 * say what to write (it throws an HttpsError to refuse).
 * @param {string} orderId The order.
 * @param {Function} step Checks and returns the fields to write (history included).
 * @return {Promise<FirebaseFirestore.DocumentData>} The order as it was before the step.
 */
export async function transition(
  orderId: string,
  step: (order: FirebaseFirestore.DocumentData, nowMs: number) => Record<string, unknown>
): Promise<FirebaseFirestore.DocumentData> {
  if (!orderId) throw new HttpsError("invalid-argument", "orderId is required");
  const ref = db().collection(ORDERS).doc(orderId);
  return db().runTransaction(async (t) => {
    const order = (await t.get(ref)).data();
    if (!order) throw new HttpsError("not-found", "Order not found");
    const patch = step(order, Date.now());
    t.update(ref, {...patch, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
    return order;
  });
}

/**
 * @param {FirebaseFirestore.DocumentData} order The order.
 * @param {string} uid The caller.
 */
export function assertSeller(order: FirebaseFirestore.DocumentData, uid: string): void {
  if (order.providerId !== uid) throw new HttpsError("permission-denied", "This is not your order");
  if (order.paymentStatus !== "escrow_held") throw new HttpsError("failed-precondition", "This order hasn't been paid");
}

/**
 * @param {FirebaseFirestore.DocumentData} order The order.
 * @param {string} uid The caller.
 */
export function assertBuyer(order: FirebaseFirestore.DocumentData, uid: string): void {
  if (order.buyerId !== uid) throw new HttpsError("permission-denied", "This is not your order");
  if (order.paymentStatus !== "escrow_held") throw new HttpsError("failed-precondition", "This order has no payment held in escrow");
}

/**
 * @param {FirebaseFirestore.DocumentData} order The order.
 * @param {string[]} allowed The states this step may start from.
 * @param {string} what What the caller tried, for the message.
 */
export function assertStatus(order: FirebaseFirestore.DocumentData, allowed: string[], what: string): void {
  if (!allowed.includes(order.deliveryStatus)) {
    throw new HttpsError("failed-precondition", `You can't ${what}: this order is ${String(order.deliveryStatus || "unknown").replace(/_/g, " ")}`);
  }
}

/**
 * @param {unknown} v Text from the client.
 * @param {number} max The longest allowed.
 * @return {string} Trimmed and cut to length.
 */
export function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/**
 * @param {Record<string, unknown>} request The callable request.
 * @return {string} The caller's uid.
 */
export function uidOf(request: {auth?: {uid: string}}): string {
  if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in first");
  return request.auth.uid;
}

// ----------------------------------------------------------------------------- seller

/** Seller accepts a paid order: they commit to ship by shipBy. */
export const acceptProductOrder = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  const orderId = text(request.data?.orderId, 128);
  const [settings, seller] = await Promise.all([loadOrderSettings(db()), db().collection("users").doc(uid).get()]);
  const handlingDays = handlingDaysFor(seller.data()?.handlingDays, settings);
  let shipBy = 0;
  const order = await transition(orderId, (o, nowMs) => {
    assertSeller(o, uid);
    assertStatus(o, ["order_placed"], "accept this order");
    const d = acceptedDeadlines(nowMs, handlingDays);
    shipBy = Number(d.shipBy);
    return {
      deliveryStatus: "confirmed", acceptedAt: admin.firestore.Timestamp.fromMillis(nowMs), ...asFields(d),
      history: historyEntry("confirmed", "seller", `Accepted; ships by ${when(shipBy)}`, uid),
    };
  });
  const label = labelOf(order, orderId);
  await tell(String(order.buyerId), orderId, "✅ Seller confirmed your order",
    `${order.providerName || "The seller"} is preparing order #${label}. ` +
    (order.deliveryOption === "pickup" ? `It'll be ready to collect by ${when(shipBy)}.` : `It ships by ${when(shipBy)}.`),
    "buyer", "marketplace_order_confirmed");
  return {success: true, shipBy};
});

/** Seller declines a paid order, with a reason: the buyer is refunded in full. */
export const declineProductOrder = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  await guardMoneyCall(request, "order_cancel");
  const orderId = text(request.data?.orderId, 128);
  const reason = String(request.data?.reason || "") as DeclineReason;
  if (!(reason in DECLINE_REASONS)) throw new HttpsError("invalid-argument", "Choose why you can't take this order");
  const note = text(request.data?.note, 300);
  const r = await refundUndeliveredOrder(orderId, {
    reason: `declined:${reason}`, by: "seller", byUid: uid, note: DECLINE_REASONS[reason] + (note ? `: ${note}` : ""),
    allowed: ["order_placed"], strict: true, zeroStock: reason === "out_of_stock",
    check: (o) => assertSeller(o, uid),
  });
  if (!r) throw new HttpsError("failed-precondition", "This order hasn't been paid");
  await startCardRefundIfAny(orderId, r);
  await tellCancelled(orderId, r, `${r.order?.providerName || "The seller"} couldn't take your order (${DECLINE_REASONS[reason].toLowerCase()})`,
    `You declined order #${labelOf(r.order || {}, orderId)}; the buyer has been refunded.`);
  return {success: true, refunded: r.amount};
});

/**
 * The tracking fields a seller may send (the dispatch form).
 * @param {unknown} raw The request's trackingInfo.
 * @return {Record<string, string>} Cleaned fields.
 */
function trackingFrom(raw: unknown): Record<string, string> {
  const r = (raw || {}) as Record<string, unknown>;
  const out: Record<string, string> = {
    courierName: text(r.courierName, 60) || "Courier",
    trackingNumber: text(r.trackingNumber, 60),
    riderName: text(r.riderName, 80),
    riderPhone: text(r.riderPhone, 20),
    pickupAddress: text(r.pickupAddress, 200),
    dispatchNotes: text(r.dispatchNotes, 500),
    estimatedDeliveryDate: text(r.estimatedDeliveryDate, 80),
  };
  if (!out.trackingNumber && !out.riderPhone) throw new HttpsError("invalid-argument", "Give the rider's phone number or a tracking number");
  return out;
}

/**
 * Seller hands the order to a courier (or edits the tracking of one already
 * dispatched). Shipping also answers a pending cancellation request: refused.
 */
export const markOrderDispatched = onCall({...CALLABLE, secrets: ["EMAIL_PASSWORD"]}, async (request) => {
  const uid = uidOf(request);
  const orderId = text(request.data?.orderId, 128);
  const tracking = trackingFrom(request.data?.trackingInfo);
  const settings = await loadOrderSettings(db());
  let firstDispatch = false;
  let deliverBy = 0;
  let refusedRequest = false;
  const order = await transition(orderId, (o, nowMs) => {
    assertSeller(o, uid);
    if (o.deliveryStatus === "dispatched") {
      // Editing the details: the deadlines stay as they were.
      const prev = (o.trackingInfo || {}) as Record<string, unknown>;
      return {trackingInfo: {...prev, ...tracking}, history: historyEntry("tracking_updated", "seller", "Tracking details updated", uid)};
    }
    assertStatus(o, ["confirmed", "processing"], "ship this order");
    if (o.deliveryOption === "pickup") throw new HttpsError("failed-precondition", "This is a pickup order: mark it ready for pickup instead");
    firstDispatch = true;
    const d = dispatchedDeadlines(nowMs, o.shippingQuote?.etaMaxDays, settings);
    deliverBy = Number(d.deliverBy);
    refusedRequest = o.cancellationRequest?.status === "pending";
    const late = ms(o.shipBy) !== null && nowMs > (ms(o.shipBy) as number);
    return {
      deliveryStatus: "dispatched",
      dispatchedAt: admin.firestore.Timestamp.fromMillis(nowMs),
      ...(late ? {shippedLate: true} : {}),
      trackingInfo: {...tracking, dispatchDate: admin.firestore.Timestamp.fromMillis(nowMs)},
      ...asFields(d),
      ...(refusedRequest ? {"cancellationRequest.status": "refused", "cancellationRequest.answeredAt": admin.firestore.Timestamp.fromMillis(nowMs), "cancelRespondBy": null} : {}),
      history: historyEntry("dispatched", "seller", `Shipped with ${tracking.courierName}${tracking.trackingNumber ? ` (${tracking.trackingNumber})` : ""}`, uid),
    };
  });
  if (!firstDispatch) return {success: true, updated: true};

  const label = labelOf(order, orderId);
  const details: Array<[string, string]> = [["Order", `#${label}`], ["Seller", String(order.providerName || "Seller")], ["Courier", tracking.courierName]];
  if (tracking.trackingNumber) details.push(["Tracking number", tracking.trackingNumber]);
  if (tracking.riderName || tracking.riderPhone) details.push(["Rider", [tracking.riderName, tracking.riderPhone].filter(Boolean).join(" · ")]);
  details.push(["Should arrive by", when(deliverBy)]);
  await tell(String(order.buyerId), orderId, "🚚 Your order is on its way",
    `${order.providerName || "The seller"} has shipped order #${label}` + (refusedRequest ? " (so it can't be cancelled now)" : "") +
    ". Give your delivery PIN only once you have the items.", "buyer", "marketplace_order_dispatched");
  await sendUserEmail(String(order.buyerId), {
    subject: `Your order #${label} is on its way`,
    title: "Your order is on its way",
    emoji: "",
    paragraphs: [
      `${order.providerName || "The seller"} has dispatched your order.`,
      "When it arrives, check the items first, then give the rider your delivery PIN (it's in My Orders). Your payment stays in escrow until then.",
      `If it hasn't arrived by ${when(deliverBy)}, you can tell us from the order page and we'll step in.`,
    ],
    details,
    cta: {label: "Track my order", path: `/order/product/${orderId}`, app: "user"},
  });
  return {success: true, deliverBy};
});

/** Seller: a pickup order is ready for the buyer to collect. */
export const markReadyForPickup = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  const orderId = text(request.data?.orderId, 128);
  const note = text(request.data?.note, 300);
  const settings = await loadOrderSettings(db());
  let pickupBy = 0;
  const order = await transition(orderId, (o, nowMs) => {
    assertSeller(o, uid);
    assertStatus(o, ["confirmed", "processing"], "mark this order ready");
    if (o.deliveryOption !== "pickup") throw new HttpsError("failed-precondition", "This order is for delivery: mark it shipped instead");
    const d = pickupDeadlines(nowMs, settings);
    pickupBy = Number(d.pickupBy);
    const late = ms(o.shipBy) !== null && nowMs > (ms(o.shipBy) as number);
    return {
      deliveryStatus: "ready_for_pickup",
      readyAt: admin.firestore.Timestamp.fromMillis(nowMs),
      dispatchedAt: admin.firestore.Timestamp.fromMillis(nowMs),
      ...(late ? {shippedLate: true} : {}),
      ...(note ? {pickupNote: note} : {}),
      ...asFields(d),
      ...(o.cancellationRequest?.status === "pending" ? {"cancellationRequest.status": "refused", "cancelRespondBy": null} : {}),
      history: historyEntry("ready_for_pickup", "seller", note || "Ready to collect", uid),
    };
  });
  await tell(String(order.buyerId), orderId, "📦 Ready to collect",
    `Order #${labelOf(order, orderId)} is ready at ${order.providerName || "the seller"}'s. Collect it by ${when(pickupBy)} and give your delivery PIN when you have it.`,
    "buyer", "marketplace_order_ready");
  return {success: true, pickupBy};
});

/**
 * Check a delivery photo is one this seller uploaded for this order
 * (product_delivery/{orderId}/{uid}/... in our Storage bucket).
 * @param {unknown} raw The download URL.
 * @param {string} orderId The order.
 * @param {string} uid The seller.
 * @return {string | null} The URL, or null when none was sent.
 */
export function deliveryPhotoUrl(raw: unknown, orderId: string, uid: string): string | null {
  const url = text(raw, 2000);
  if (!url) return null;
  const host = url.startsWith("https://firebasestorage.googleapis.com/") ||
    (process.env.FUNCTIONS_EMULATOR === "true" && url.startsWith("http://127.0.0.1:"));
  if (!host || !url.includes(`/o/product_delivery%2F${encodeURIComponent(orderId)}%2F${encodeURIComponent(uid)}%2F`)) {
    throw new HttpsError("invalid-argument", "Upload the delivery photo from the app");
  }
  return url;
}

/** Seller or rider: the items were handed over. The buyer has 72h to confirm or dispute. */
export const markOrderDeliveryClaimed = onCall({...CALLABLE, secrets: ["EMAIL_PASSWORD"]}, async (request) => {
  const uid = uidOf(request);
  const orderId = text(request.data?.orderId, 128);
  const photo = deliveryPhotoUrl(request.data?.photoUrl, orderId, uid);
  const note = text(request.data?.note, 300);
  const settings = await loadOrderSettings(db());
  let autoCompleteAt = 0;
  const order = await transition(orderId, (o, nowMs) => {
    assertSeller(o, uid);
    assertStatus(o, ["dispatched"], "mark this order delivered");
    const d = claimedDeadlines(nowMs, settings);
    autoCompleteAt = Number(d.autoCompleteAt);
    return {
      deliveryStatus: "delivery_claimed",
      deliveryClaimedAt: admin.firestore.Timestamp.fromMillis(nowMs),
      ...(photo ? {deliveryPhotoUrl: photo} : {}),
      ...(note ? {deliveryNote: note} : {}),
      ...asFields(d),
      history: historyEntry("delivery_claimed", "seller", note || "Marked delivered" + (photo ? " with a photo" : ""), uid),
    };
  });
  const label = labelOf(order, orderId);
  await tell(String(order.buyerId), orderId, "📬 Delivered?",
    `${order.providerName || "The seller"} says order #${label} was delivered. Confirm it, or report a problem by ${when(autoCompleteAt)}; ` +
    "after that the order completes and the seller is paid.", "buyer", "marketplace_order_delivery_claimed");
  await sendUserEmail(String(order.buyerId), {
    subject: `Was order #${label} delivered?`,
    title: "Did your order arrive?",
    emoji: "",
    paragraphs: [
      `${order.providerName || "The seller"} has marked order #${label} as delivered.`,
      `If you have it, confirm in the app. If something's wrong or it never came, report it before ${when(autoCompleteAt)}. ` +
      "After that the order completes on its own and your payment goes to the seller.",
    ],
    cta: {label: "Check my order", path: `/order/product/${orderId}`, app: "user"},
  });
  return {success: true, autoCompleteAt};
});

/** Seller: a delivery attempt failed (buyer unreachable). The last allowed attempt cancels the order. */
export const recordFailedDelivery = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  await guardMoneyCall(request, "order_cancel");
  const orderId = text(request.data?.orderId, 128);
  const note = text(request.data?.note, 300);
  if (!note) throw new HttpsError("invalid-argument", "Say what happened (e.g. the buyer didn't answer the phone)");
  const settings = await loadOrderSettings(db());
  let attempts = 0;
  const order = await transition(orderId, (o) => {
    assertSeller(o, uid);
    assertStatus(o, ["dispatched"], "record a failed delivery");
    attempts = (Number(o.failedAttempts) || 0) + 1;
    return {
      failedAttempts: attempts,
      history: historyEntry("delivery_failed", "seller", `Attempt ${attempts}: ${note}`, uid),
    };
  });
  const label = labelOf(order, orderId);
  if (attempts < settings.maxFailedAttempts) {
    await tell(String(order.buyerId), orderId, "📞 We couldn't deliver your order",
      `The delivery of order #${label} failed: "${note}". Please call or message the seller to arrange it. ` +
      `After ${settings.maxFailedAttempts} failed attempts the order is cancelled and the delivery fee isn't refunded.`,
      "buyer", "marketplace_delivery_failed");
    return {success: true, attempts, cancelled: false};
  }
  // The last attempt (decided 2026-11-25): the buyer gets the items back in full, the seller keeps the delivery fee.
  const r = await refundUndeliveredOrder(orderId, {
    reason: "failed_delivery", by: "system", note: `Cancelled after ${attempts} failed delivery attempts`,
    allowed: ["dispatched"], keepShippingFee: true,
  });
  await startCardRefundIfAny(orderId, r);
  await tellCancelled(orderId, r, `We couldn't deliver order #${label} after ${attempts} attempts, so it was cancelled. ` +
    "The items are refunded; the delivery fee went to the seller for the trips",
  `Order #${label} was cancelled after ${attempts} failed delivery attempts. The buyer got the items refunded.`);
  return {success: true, attempts, cancelled: true};
});

/** Seller approves a buyer's cancellation request (to refuse, ship it with tracking). */
export const respondToCancellation = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  await guardMoneyCall(request, "order_cancel");
  const orderId = text(request.data?.orderId, 128);
  if (request.data?.approve !== true) {
    throw new HttpsError("invalid-argument", "To keep the order, ship it and add the tracking details; that answers the request.");
  }
  const r = await refundUndeliveredOrder(orderId, {
    reason: "buyer_request_approved", by: "buyer", note: "The seller approved the buyer's cancellation request",
    allowed: ["confirmed", "processing"], strict: true,
    check: (o) => {
      assertSeller(o, uid);
      if (o.cancellationRequest?.status !== "pending") throw new HttpsError("failed-precondition", "There's no cancellation request waiting on this order");
    },
    extra: {"cancellationRequest.status": "approved", "cancellationRequest.answeredAt": admin.firestore.FieldValue.serverTimestamp()},
  });
  await startCardRefundIfAny(orderId, r);
  await tellCancelled(orderId, r, "The seller agreed to cancel your order", "You approved the cancellation; the buyer has been refunded.");
  return {success: true};
});

// ----------------------------------------------------------------------------- buyer

/**
 * Buyer cancels at once: before the seller accepts, or once the seller is past shipBy.
 * Later than that it's a request (requestOrderCancellation).
 */
export const cancelProductOrder = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  await guardMoneyCall(request, "order_cancel");
  const orderId = text(request.data?.orderId, 128);
  const reasonKey = String(request.data?.reason || "other") as keyof typeof BUYER_CANCEL_REASONS;
  const reason = BUYER_CANCEL_REASONS[reasonKey] || BUYER_CANCEL_REASONS.other;
  const note = text(request.data?.note, 300);
  let late = false;
  const r = await refundUndeliveredOrder(orderId, {
    reason: `buyer:${reasonKey in BUYER_CANCEL_REASONS ? reasonKey : "other"}`, by: "buyer", byUid: uid,
    note: reason + (note ? `: ${note}` : ""),
    allowed: ["order_placed", "confirmed", "processing"], strict: true,
    check: (o) => {
      assertBuyer(o, uid);
      const mode = buyerCancelMode(o.deliveryStatus, ms(o.shipBy), o.cancellationRequest?.status === "pending", Date.now());
      if (mode !== "instant") {
        throw new HttpsError("failed-precondition", "The seller has accepted this order, so you can ask them to cancel it instead.");
      }
      late = o.deliveryStatus !== "order_placed";
      // Cancelled because the seller was late to ship: that counts against the seller.
      return late ? {sellerMiss: "ship"} : {};
    },
  });
  await startCardRefundIfAny(orderId, r);
  await tellCancelled(orderId, r, "You cancelled your order",
    late ? `The buyer cancelled order #${labelOf(r?.order || {}, orderId)} because it wasn't shipped on time.` :
      `The buyer cancelled order #${labelOf(r?.order || {}, orderId)} before you accepted it.`);
  return {success: true, refunded: r?.amount || 0, to: r?.to || "wallet"};
});

/** Buyer asks the seller to cancel an accepted order; silence for 24h approves it. */
export const requestOrderCancellation = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  const orderId = text(request.data?.orderId, 128);
  const reasonKey = String(request.data?.reason || "other") as keyof typeof BUYER_CANCEL_REASONS;
  const reason = BUYER_CANCEL_REASONS[reasonKey] || BUYER_CANCEL_REASONS.other;
  const note = text(request.data?.note, 300);
  const settings = await loadOrderSettings(db());
  let respondBy = 0;
  const order = await transition(orderId, (o, nowMs) => {
    assertBuyer(o, uid);
    const mode = buyerCancelMode(o.deliveryStatus, ms(o.shipBy), o.cancellationRequest?.status === "pending", nowMs);
    if (mode === "instant") throw new HttpsError("failed-precondition", "You can cancel this order straight away.");
    if (mode === "pending") throw new HttpsError("failed-precondition", "You've already asked the seller to cancel this order.");
    if (mode === "none") throw new HttpsError("failed-precondition", "This order has shipped, so it can't be cancelled. You can report a problem once it arrives.");
    respondBy = nowMs + settings.cancelResponseHours * HOUR;
    return {
      cancellationRequest: {status: "pending", reason, note, requestedAt: admin.firestore.Timestamp.fromMillis(nowMs)},
      cancelRespondBy: admin.firestore.Timestamp.fromMillis(respondBy),
      history: historyEntry("cancellation_requested", "buyer", reason + (note ? `: ${note}` : ""), uid),
    };
  });
  await tell(String(order.providerId), orderId, "Cancellation requested",
    `The buyer of order #${labelOf(order, orderId)} wants to cancel (${reason.toLowerCase()}). Approve it, or ship the order with tracking ` +
    `to keep it. If you don't answer by ${when(respondBy)}, it's cancelled and refunded.`, "seller", "marketplace_cancel_requested");
  return {success: true, respondBy};
});

const DISPUTE_CATEGORIES = new Set(["not_received", "damaged", "wrong_item", "missing_items", "not_as_described", "counterfeit", "other"]);

/** Buyer opens a dispute: the order freezes (no deadlines run) until support settles it. */
export const openProductOrderDispute = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  const orderId = text(request.data?.orderId, 128);
  const category = String(request.data?.category || "other");
  if (!DISPUTE_CATEGORIES.has(category)) throw new HttpsError("invalid-argument", "Choose what went wrong");
  const details = text(request.data?.details, 1000);
  if (details.length < 10) throw new HttpsError("invalid-argument", "Describe the problem in a sentence or two");
  const images = (Array.isArray(request.data?.images) ? request.data.images : []).slice(0, 3)
    .map((u: unknown) => text(u, 2000))
    .filter((u: string) => u.startsWith("https://firebasestorage.googleapis.com/") && u.includes(`/o/product_disputes%2F${encodeURIComponent(orderId)}%2F`));
  const label = String(request.data?.label || category).slice(0, 60);
  const order = await transition(orderId, (o, nowMs) => {
    assertBuyer(o, uid);
    assertStatus(o, ["confirmed", "processing", "dispatched", "delivery_claimed", "ready_for_pickup"], "open a dispute");
    if (category === "not_received" && o.deliveryStatus === "dispatched" && (ms(o.deliverBy) ?? Infinity) > nowMs) {
      throw new HttpsError("failed-precondition", `It's still on its way: you can report it missing from ${when(ms(o.deliverBy) as number)}.`);
    }
    return {
      deliveryStatus: "disputed",
      disputedFrom: o.deliveryStatus,
      disputeCategory: category,
      disputeReason: `${label}: ${details}`,
      disputeDetails: details,
      disputeEvidenceImages: images,
      disputedAt: admin.firestore.Timestamp.fromMillis(nowMs),
      // Frozen: support decides. "Not received" puts the burden of proof on the seller.
      reminderAt: null, reminderKind: null, cancelRespondBy: null,
      ...(category === "not_received" ? {proofOfDeliveryRequired: true} : {}),
      history: historyEntry("disputed", "buyer", `${label}: ${details}`, uid),
    };
  });
  const orderLabel = labelOf(order, orderId);
  await tell(String(order.providerId), orderId, "⚠️ The buyer reported a problem",
    `Order #${orderLabel}: ${label}. The payment stays held while EazyBuka support looks into it.` +
    (category === "not_received" ? " Send support your proof of delivery (photo, courier receipt) to be paid." : ""),
    "seller", "marketplace_order_disputed");
  await raiseAlert(db(), {
    kind: "order_dispute", key: orderId,
    subject: `Marketplace dispute: order ${orderLabel}`,
    message: `${label}: ${details} (order ${orderId}, ${naira(Number(order.totalAmount) || 0)}, seller ${order.providerName || order.providerId}).`,
    details: {orderId, category},
  }).catch((e) => logger.warn("Dispute alert failed:", e));
  return {success: true};
});

// ----------------------------------------------------------------------------- admin

/** The deadline field that's running for each state. */
const RUNNING_DEADLINE: Record<string, string> = {
  order_placed: "acceptBy", confirmed: "shipBy", processing: "shipBy", dispatched: "deliverBy",
  delivery_claimed: "autoCompleteAt", ready_for_pickup: "pickupBy",
  ...RETURN_DEADLINE,
};

/** Admin: give an order more time (with a note); its timer moves with it. */
export const adminExtendOrderDeadline = onCall({region: "us-central1", cors: true}, async (request) => {
  if (!(await verifyAdminAuth(request))) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");
  const uid = request.auth!.uid;
  const orderId = text(request.data?.orderId, 128);
  const hours = Number(request.data?.hours);
  const note = text(request.data?.note, 300);
  if (!Number.isInteger(hours) || hours < 1 || hours > 24 * 14) throw new HttpsError("invalid-argument", "Extend by 1 hour to 14 days");
  if (!note) throw new HttpsError("invalid-argument", "Add a note saying why");
  let field = "";
  await transition(orderId, (o, nowMs) => {
    field = RUNNING_DEADLINE[o.deliveryStatus] || "";
    if (!field) throw new HttpsError("failed-precondition", `A ${String(o.deliveryStatus).replace(/_/g, " ")} order has no deadline to extend`);
    const from = Math.max(ms(o[field]) ?? nowMs, nowMs);
    const to = from + hours * HOUR;
    const reminder = ms(o.reminderAt);
    return {
      [field]: admin.firestore.Timestamp.fromMillis(to),
      ...(reminder !== null ? {reminderAt: admin.firestore.Timestamp.fromMillis(Math.max(reminder, nowMs) + hours * HOUR)} : {}),
      ...(o.needsAdmin ? {needsAdmin: null} : {}),
      history: historyEntry("deadline_extended", "admin", `${field} +${hours}h: ${note}`, uid),
    };
  });
  return {success: true, field};
});

/**
 * Admin: orders that need a person. Anything flagged (pickup not collected, a
 * deadline the scheduler couldn't handle), anything over a deadline by more than
 * an hour (the scheduler runs every 15 minutes, so that means it's stuck), and
 * shipped orders past their arrival date.
 */
export const listStuckOrders = onCall({region: "us-central1", cors: true}, async (request) => {
  if (!(await verifyAdminAuth(request))) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");
  const now = Date.now();
  const stale = admin.firestore.Timestamp.fromMillis(now - HOUR);
  const orders = db().collection(ORDERS);
  const queries: Array<[string, FirebaseFirestore.Query]> = [
    ["Needs support", orders.where("needsAdmin", "!=", null)],
    ["Not accepted in time", orders.where("deliveryStatus", "==", "order_placed").where("acceptBy", "<=", stale)],
    ["Not shipped in time", orders.where("deliveryStatus", "==", "confirmed").where("shipBy", "<=", stale)],
    ["Past its arrival date", orders.where("deliveryStatus", "==", "dispatched").where("deliverBy", "<=", admin.firestore.Timestamp.fromMillis(now))],
    ["Not completed in time", orders.where("deliveryStatus", "==", "delivery_claimed").where("autoCompleteAt", "<=", stale)],
    ["Not collected", orders.where("deliveryStatus", "==", "ready_for_pickup").where("pickupBy", "<=", admin.firestore.Timestamp.fromMillis(now))],
    ["Disputed", orders.where("deliveryStatus", "==", "disputed")],
    // Returns window (spec 0009 Phase 3): the scheduler should have moved these on.
    ...RETURN_STATUSES.map((status) => ["Return step overdue",
      orders.where("deliveryStatus", "==", status).where(RETURN_DEADLINE[status], "<=", stale)] as [string, FirebaseFirestore.Query]),
  ];
  const seen = new Map<string, Record<string, unknown>>();
  for (const [why, q] of queries) {
    const snap = await q.limit(100).get().catch((e) => {
      logger.warn(`Stuck orders query "${why}" failed (index still building?):`, e);
      return null;
    });
    for (const d of snap?.docs || []) {
      const o = d.data();
      if (!OPEN_STATUSES.includes(o.deliveryStatus) && !RETURN_STATUSES.includes(o.deliveryStatus) && o.deliveryStatus !== "disputed") continue;
      const prev = seen.get(d.id);
      if (prev) {
        (prev.reasons as string[]).push(why);
        continue;
      }
      const deadlineField = RUNNING_DEADLINE[o.deliveryStatus];
      seen.set(d.id, {
        id: d.id, orderNumber: o.orderNumber || null, buyerName: o.buyerName || "", providerName: o.providerName || "",
        deliveryStatus: o.deliveryStatus, totalAmount: Number(o.totalAmount) || 0, paymentMethod: o.paymentMethod || null,
        deadlineField: deadlineField || null, deadline: deadlineField ? ms(o[deadlineField]) : null,
        needsAdmin: o.needsAdmin || null, disputeReason: o.disputeReason || null, disputedAt: ms(o.disputedAt),
        reasons: [why],
      });
    }
  }
  const list = [...seen.values()].sort((a, b) => (Number(a.deadline ?? a.disputedAt) || 0) - (Number(b.deadline ?? b.disputedAt) || 0));
  return {orders: list, at: now};
});

// Re-exported for the scheduler and tests.
export {DAY, OrderActor, OrderSettings};
