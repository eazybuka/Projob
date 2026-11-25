// =============================================================================
// RETURNS WINDOW: the steps after delivery (spec 0009, Phase 3 item 11)
//
// Delivery (PIN, the buyer's confirmation, or the 72h auto-complete) puts an
// order in "delivered" with the seller's money still in escrow until
// returnWindowEndsAt (stageOrderDelivered in marketplace.ts). From there:
//
//   buyer   keepOrderItem            delivered / return_requested / return_accepted → completed, seller paid
//           requestOrderReturn       delivered → return_requested (reason, details, photos for faults)
//           markReturnSent           return_accepted → return_shipped (courier, tracking)
//   seller  respondToReturn          accept → return_accepted; refuse (with a note) → disputed, for support
//           confirmReturnReceived    return_shipped → returned + refunded
//           reportReturnProblem      return_shipped → disputed, for support
//
// Refunds go through refundUndeliveredOrder (the money is still held): a fault is
// refunded in full and not put back on sale; a change of mind refunds the items
// and the seller keeps the delivery fee (decided 2026-11-25). Support settles a
// disputed return with adminSettleProductOrder, like any other dispute.
// advanceProductOrders runs each deadline (releaseOrderAfterWindow and friends below).
// =============================================================================

import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {naira, sendUserEmail} from "../shared/email.js";
import {guardMoneyCall} from "./guards.js";
import {raiseAlert} from "./alerts.js";
import {historyEntry, refundUndeliveredOrder} from "./order-refunds.js";
import {stageProductEscrowRelease, tellEscrowReleased} from "./marketplace.js";
import {
  CALLABLE, assertBuyer, assertSeller, assertStatus, labelOf, ms, refundWords, startCardRefundIfAny, tell, text, transition, uidOf, when,
} from "./order-lifecycle.js";
import {
  RETURN_REASONS, ReturnSettings, isFaultReason, loadReturnSettings, receiveByFrom, respondByFrom, returnRefusal, sendByFrom, whoShipsReturn,
} from "./return-rules.js";

const db = () => admin.firestore();
const ORDERS = "product_orders";
const at = (t: number) => admin.firestore.Timestamp.fromMillis(t);

/** Raised inside a scheduler transaction when the order moved on (or was extended) meanwhile. */
const MOVED_ON = "moved_on";

/**
 * Up to 3 photos the caller uploaded for this return (product_returns/{orderId}/{uid}/...).
 * @param {unknown} raw The URLs sent.
 * @param {string} orderId The order.
 * @param {string} uid Who uploaded them.
 * @return {string[]} The accepted URLs.
 */
export function returnPhotos(raw: unknown, orderId: string, uid: string): string[] {
  const prefix = `/o/product_returns%2F${encodeURIComponent(orderId)}%2F${encodeURIComponent(uid)}%2F`;
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > 3) throw new HttpsError("invalid-argument", "Up to 3 photos");
  return list.map((u) => text(u, 2000)).filter(Boolean).map((url) => {
    const host = url.startsWith("https://firebasestorage.googleapis.com/") ||
      (process.env.FUNCTIONS_EMULATOR === "true" && url.startsWith("http://127.0.0.1:"));
    if (!host || !url.includes(prefix)) throw new HttpsError("invalid-argument", "Upload the photos from the app");
    return url;
  });
}

/**
 * Pay the seller now that the buyer won't return it: the one release path after delivery.
 * @param {string} orderId The order.
 * @param {string} reason "buyer_kept", "buyer_reviewed", "return_window_closed" or "return_lapsed".
 * @param {string[]} allowed The states this release may run from.
 * @param {Function} check Extra checks on the order read in the transaction: throw to refuse, or return more fields to write.
 * @return {Promise<{payout: number, order: FirebaseFirestore.DocumentData} | null>} What was paid, or null when nothing happened.
 */
export async function releaseHeldOrder(
  orderId: string, reason: string, allowed: string[],
  check: (o: FirebaseFirestore.DocumentData) => Record<string, unknown> | void = () => undefined
): Promise<{payout: number; order: FirebaseFirestore.DocumentData} | null> {
  const ref = db().collection(ORDERS).doc(orderId);
  return db().runTransaction(async (t) => {
    const o = (await t.get(ref)).data();
    if (!o) throw new HttpsError("not-found", "Order not found");
    if (o.paymentStatus !== "escrow_held" || !allowed.includes(o.deliveryStatus)) return null;
    const extra = check(o) || {};
    const payout = await stageProductEscrowRelease(t, ref, o, reason);
    if (Object.keys(extra).length) t.update(ref, extra);
    return {payout, order: o};
  });
}

// ----------------------------------------------------------------------------- buyer

/** Buyer is happy with it (or changes their mind about a return): the seller is paid now. */
export const keepOrderItem = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  await guardMoneyCall(request, "order_cancel");
  const orderId = text(request.data?.orderId, 128);
  if (!orderId) throw new HttpsError("invalid-argument", "orderId is required");
  let withdrew = false;
  const r = await releaseHeldOrder(orderId, "buyer_kept", ["delivered", "return_requested", "return_accepted"], (o) => {
    assertBuyer(o, uid);
    withdrew = o.deliveryStatus !== "delivered";
    return withdrew ? {"returnRequest.status": "withdrawn", "returnRespondBy": null, "returnSendBy": null} : {};
  });
  if (!r) {
    const o = (await db().collection(ORDERS).doc(orderId).get()).data();
    if (o && o.buyerId !== uid) throw new HttpsError("permission-denied", "This is not your order");
    throw new HttpsError("failed-precondition", o?.deliveryStatus === "return_shipped" ?
      "You've already sent it back; the seller confirms it arrived and you're refunded." :
      `This order is ${String(o?.deliveryStatus || "unknown").replace(/_/g, " ")}`);
  }
  if (withdrew) {
    await tell(String(r.order.providerId), orderId, "Return withdrawn",
      `The buyer of order #${labelOf(r.order, orderId)} decided to keep it.`, "seller", "marketplace_return_withdrawn");
  }
  await tellEscrowReleased(r.order, orderId, r.payout, false);
  return {success: true, payoutAmount: r.payout};
});

/** Buyer asks to return a delivered order, within the window. */
export const requestOrderReturn = onCall({...CALLABLE, secrets: ["EMAIL_PASSWORD"]}, async (request) => {
  const uid = uidOf(request);
  const orderId = text(request.data?.orderId, 128);
  const reason = String(request.data?.reason || "");
  const details = text(request.data?.details, 1000);
  const images = returnPhotos(request.data?.images, orderId, uid);
  const settings = await loadReturnSettings(db());
  const fault = isFaultReason(reason);
  if (fault && details.length < 10) throw new HttpsError("invalid-argument", "Describe the problem in a sentence or two");
  if (fault && images.length === 0) throw new HttpsError("invalid-argument", "Add at least one photo of the problem");
  let respondBy = 0;
  const order = await transition(orderId, (o, nowMs) => {
    assertBuyer(o, uid);
    assertStatus(o, ["delivered"], "return this order");
    const ends = ms(o.returnWindowEndsAt);
    if (ends !== null && nowMs > ends) throw new HttpsError("failed-precondition", `The return window closed on ${when(ends)}`);
    const refusal = returnRefusal(reason, Array.isArray(o.items) ? o.items : [], settings);
    if (refusal) throw new HttpsError("failed-precondition", refusal);
    respondBy = respondByFrom(nowMs, settings);
    const label = RETURN_REASONS[reason as keyof typeof RETURN_REASONS];
    return {
      deliveryStatus: "return_requested",
      returnRequest: {
        status: "pending", reason, label, details, images, fault,
        shippedBy: whoShipsReturn(reason, settings), requestedAt: at(nowMs),
      },
      returnRespondBy: at(respondBy),
      reminderAt: null, reminderKind: null,
      history: historyEntry("return_requested", "buyer", `${label}${details ? `: ${details}` : ""}`, uid),
    };
  });
  const label = labelOf(order, orderId);
  const why = RETURN_REASONS[reason as keyof typeof RETURN_REASONS];
  await tell(String(order.providerId), orderId, "↩️ Return requested",
    `The buyer wants to return order #${label} (${why.toLowerCase()}). Accept it, or refuse and EazyBuka support decides. ` +
    `If you don't answer by ${when(respondBy)}, it's accepted.`, "seller", "marketplace_return_requested");
  await sendUserEmail(String(order.providerId), {
    subject: `Return requested: order #${label}`,
    title: "A buyer wants to return an order",
    emoji: "",
    paragraphs: [
      `The buyer of order #${label} wants to return it: ${why.toLowerCase()}.${details ? ` They said: "${details}"` : ""}`,
      `Accept or refuse by ${when(respondBy)}. If you don't answer, the return is accepted. ` +
      "Your payment stays held until the return is settled.",
    ],
    details: [["Order", `#${label}`], ["Order total", naira(Number(order.totalAmount) || 0)], ["Reason", why]],
    cta: {label: "Open your orders", path: "/marketplace/orders", app: "provider"},
  });
  return {success: true, respondBy};
});

/** Buyer has sent an accepted return back. */
export const markReturnSent = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  const orderId = text(request.data?.orderId, 128);
  const courierName = text(request.data?.courierName, 60) || "Courier";
  const trackingNumber = text(request.data?.trackingNumber, 60);
  const note = text(request.data?.note, 300);
  if (!trackingNumber && !note) throw new HttpsError("invalid-argument", "Give a tracking number, or say how you sent it");
  const settings = await loadReturnSettings(db());
  let receiveBy = 0;
  const order = await transition(orderId, (o, nowMs) => {
    assertBuyer(o, uid);
    assertStatus(o, ["return_accepted"], "mark this return sent");
    receiveBy = receiveByFrom(nowMs, settings);
    return {
      deliveryStatus: "return_shipped",
      returnShipment: {courierName, trackingNumber, note, sentAt: at(nowMs)},
      returnReceiveBy: at(receiveBy),
      history: historyEntry("return_shipped", "buyer", `Sent back with ${courierName}${trackingNumber ? ` (${trackingNumber})` : ""}${note ? `: ${note}` : ""}`, uid),
    };
  });
  await tell(String(order.providerId), orderId, "↩️ Return on its way",
    `The buyer sent order #${labelOf(order, orderId)} back with ${courierName}${trackingNumber ? ` (${trackingNumber})` : ""}. ` +
    `Confirm it arrived, or report a problem, by ${when(receiveBy)}; after that the buyer is refunded.`, "seller", "marketplace_return_shipped");
  return {success: true, receiveBy};
});

// ----------------------------------------------------------------------------- seller

/**
 * Move a return request to "accepted" (the seller, or the scheduler on their silence).
 * @param {FirebaseFirestore.DocumentData} o The order.
 * @param {number} nowMs Now.
 * @param {ReturnSettings} settings The settings.
 * @param {string} by Who accepted.
 * @param {string} instructions Where and how to send it, from the seller.
 * @param {string} uid The seller, when it was them.
 * @return {Record<string, unknown>} The fields to write.
 */
function acceptedFields(o: FirebaseFirestore.DocumentData, nowMs: number, settings: ReturnSettings,
  by: "seller" | "system", instructions: string, uid?: string): Record<string, unknown> {
  return {
    "deliveryStatus": "return_accepted",
    "returnRequest.status": "accepted",
    "returnRequest.acceptedBy": by,
    "returnRequest.answeredAt": at(nowMs),
    ...(instructions ? {"returnRequest.instructions": instructions} : {}),
    "returnRespondBy": null,
    "returnSendBy": at(sendByFrom(nowMs, settings)),
    "history": historyEntry("return_accepted", by,
      by === "system" ? "The seller didn't answer in time, so the return was accepted" : instructions || "Return accepted", uid),
  };
}

/**
 * Tell the buyer their return was accepted and what to do next.
 * @param {FirebaseFirestore.DocumentData} o The order (before the step).
 * @param {string} orderId The order id.
 * @param {number} sendBy When it must be sent by.
 * @param {string} instructions The seller's instructions, if any.
 * @param {boolean} auto Accepted because the seller didn't answer.
 */
async function tellReturnAccepted(o: FirebaseFirestore.DocumentData, orderId: string, sendBy: number, instructions: string, auto: boolean): Promise<void> {
  const label = labelOf(o, orderId);
  const sellerShips = o.returnRequest?.shippedBy === "seller";
  const how = sellerShips ?
    `${o.providerName || "The seller"} arranges and pays for the pickup; agree a time with them in chat.` :
    "Send it back at your own cost and keep the receipt.";
  await tell(String(o.buyerId), orderId, "↩️ Return accepted",
    `${auto ? "The seller didn't answer in time, so your return of" : "The seller accepted your return of"} order #${label}. ${how} ` +
    `Mark it as sent by ${when(sendBy)}.${instructions ? ` Seller's note: "${instructions}"` : ""}`, "buyer", "marketplace_return_accepted");
  await sendUserEmail(String(o.buyerId), {
    subject: `Return accepted: order #${label}`,
    title: "Your return was accepted",
    emoji: "",
    paragraphs: [
      auto ? "The seller didn't answer in time, so we accepted your return." : "The seller accepted your return.",
      how,
      ...(instructions ? [`Seller's note: "${instructions}"`] : []),
      `Mark it as sent in the app by ${when(sendBy)}, or the return lapses and the seller is paid. You're refunded once it arrives.`,
    ],
    cta: {label: "Open the order", path: `/order/product/${orderId}`, app: "user"},
  });
}

/**
 * Hand a return to support (refused, or a problem with what came back).
 * @param {FirebaseFirestore.DocumentData} o The order.
 * @param {number} nowMs Now.
 * @param {string} category "return_refused" or "return_problem".
 * @param {string} note The seller's reason.
 * @param {string[]} images The seller's photos.
 * @param {string} uid The seller.
 * @return {Record<string, unknown>} The fields to write.
 */
function disputedFields(o: FirebaseFirestore.DocumentData, nowMs: number, category: string, note: string, images: string[], uid: string): Record<string, unknown> {
  const label = category === "return_refused" ? "Seller refused the return" : "Seller reported a problem with the returned item";
  return {
    deliveryStatus: "disputed",
    disputedFrom: o.deliveryStatus,
    disputeCategory: category,
    disputeReason: `${label}: ${note}`,
    disputeDetails: note,
    disputeEvidenceImages: [...(o.returnRequest?.images || []), ...images].slice(0, 6),
    disputedAt: at(nowMs),
    returnRespondBy: null, returnReceiveBy: null, reminderAt: null, reminderKind: null,
    history: historyEntry("disputed", "seller", `${label}: ${note}`, uid),
  };
}

/**
 * Tell the buyer and support that a return went to support.
 * @param {FirebaseFirestore.DocumentData} o The order.
 * @param {string} orderId The order id.
 * @param {string} subject What happened, for support.
 * @param {string} note The seller's reason.
 */
async function escalate(o: FirebaseFirestore.DocumentData, orderId: string, subject: string, note: string): Promise<void> {
  const label = labelOf(o, orderId);
  await tell(String(o.buyerId), orderId, "EazyBuka support is looking at your return",
    `${subject} on order #${label}: "${note}". Your payment stays held while support decides; they'll contact you.`,
    "buyer", "marketplace_return_disputed");
  await raiseAlert(db(), {
    kind: "order_dispute", key: orderId,
    subject: `Marketplace return dispute: order ${label}`,
    message: `${subject}: ${note} (order ${orderId}, ${naira(Number(o.totalAmount) || 0)}, seller ${o.providerName || o.providerId}, ` +
      `buyer's reason: ${o.returnRequest?.label || "?"}). Settle it from Marketplace → orders: refund or release.`,
    details: {orderId, category: "return"},
  }).catch((e) => logger.warn("Return dispute alert failed:", e));
}

/** Seller answers a return request: accept (optionally with where to send it), or refuse with a reason (support decides). */
export const respondToReturn = onCall({...CALLABLE, secrets: ["EMAIL_PASSWORD"]}, async (request) => {
  const uid = uidOf(request);
  const orderId = text(request.data?.orderId, 128);
  const accept = request.data?.accept === true;
  const note = text(request.data?.note, 500);
  if (!accept && note.length < 10) throw new HttpsError("invalid-argument", "Say why you're refusing; EazyBuka support reads it");
  const settings = await loadReturnSettings(db());
  let sendBy = 0;
  const order = await transition(orderId, (o, nowMs) => {
    assertSeller(o, uid);
    assertStatus(o, ["return_requested"], "answer this return");
    if (!accept) return disputedFields(o, nowMs, "return_refused", note, [], uid);
    sendBy = sendByFrom(nowMs, settings);
    return acceptedFields(o, nowMs, settings, "seller", note, uid);
  });
  if (accept) await tellReturnAccepted(order, orderId, sendBy, note, false);
  else await escalate(order, orderId, "The seller refused the return", note);
  return {success: true, accepted: accept, sendBy: accept ? sendBy : null};
});

/**
 * Refund an order that came back. Works out the money from the buyer's reason:
 * a fault in full with no restock, a change of mind without the delivery fee.
 * @param {string} orderId The order.
 * @param {string} by Who confirmed it arrived (the system: the seller didn't answer in time).
 * @param {string} byUid The seller, when it was them.
 * @param {Function} check Extra checks on the order in the transaction.
 * @param {boolean} strict Refuse instead of skipping when the order already moved on.
 * @return {Promise<object | null>} The refund.
 */
export async function refundReturnedOrder(orderId: string, by: "seller" | "system", byUid: string | undefined,
  check: (o: FirebaseFirestore.DocumentData) => void, strict: boolean) {
  const current = (await db().collection(ORDERS).doc(orderId).get()).data();
  const reason = String(current?.returnRequest?.reason || "");
  const fault = isFaultReason(reason);
  const r = await refundUndeliveredOrder(orderId, {
    reason: `returned:${reason || "unknown"}`, by: by === "system" ? "system" : "seller", byUid,
    note: by === "system" ? "The seller didn't confirm the return in time, so the buyer was refunded" : "The seller received the returned item",
    allowed: ["return_shipped"], strict, finalStatus: "returned",
    keepShippingFee: !fault, restock: !fault,
    check: (o) => {
      check(o);
      if (String(o.returnRequest?.reason || "") !== reason) throw new Error(MOVED_ON);
      return {"returnedAt": admin.firestore.FieldValue.serverTimestamp(), "returnReceiveBy": null, "returnRequest.status": "refunded"};
    },
  });
  await startCardRefundIfAny(orderId, r);
  if (r && !r.skipped && r.order) {
    const o = r.order;
    const label = labelOf(o, orderId);
    const money = r.amount > 0 ? `Your ${naira(r.amount)} ${refundWords(r)}.` : "";
    const fee = r.keptFee > 0 ? ` The ${naira(r.keptFee)} delivery fee isn't refunded on a change-of-mind return.` : "";
    const credit = Number(o.creditAmount) > 0 ? ` The ${naira(Number(o.creditAmount))} EazyBuka credit you used is back too.` : "";
    await tell(String(o.buyerId), orderId, `Return refunded: order #${label}`, `${money}${fee}${credit}`.trim() || "Your return is complete.",
      "buyer", "marketplace_return_refunded");
    await sendUserEmail(String(o.buyerId), {
      subject: `Refund for your return of order #${label}`,
      title: "Your return was refunded",
      emoji: "",
      paragraphs: [by === "system" ? "The seller didn't confirm in time, so we refunded you." : "The seller received the item you sent back.",
        ...(money ? [money] : []), ...(fee ? [fee.trim()] : []), ...(credit ? [credit.trim()] : [])],
      details: [["Order", `#${label}`], ...(r.amount > 0 ? [["Refund", naira(r.amount)] as [string, string]] : [])],
      cta: {label: "View the order", path: `/order/product/${orderId}`, app: "user"},
    });
    await tell(String(o.providerId), orderId, `Order #${label} returned`,
      (by === "system" ? "You didn't confirm the return in time, so the buyer was refunded." : "The buyer has been refunded.") +
      (r.keptFee > 0 ? ` You keep the ${naira(r.keptFee)} delivery fee.` : ""), "seller", "marketplace_return_refunded");
  }
  return r;
}

/** Seller: the returned item arrived. The buyer is refunded. */
export const confirmReturnReceived = onCall({...CALLABLE, secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"]}, async (request) => {
  const uid = uidOf(request);
  await guardMoneyCall(request, "order_cancel");
  const orderId = text(request.data?.orderId, 128);
  if (!orderId) throw new HttpsError("invalid-argument", "orderId is required");
  const r = await refundReturnedOrder(orderId, "seller", uid, (o) => assertSeller(o, uid), true);
  return {success: true, refunded: r?.amount || 0, keptFee: r?.keptFee || 0};
});

/** Seller: something's wrong with what came back (not the item, damaged by the buyer, never arrived). Support decides. */
export const reportReturnProblem = onCall(CALLABLE, async (request) => {
  const uid = uidOf(request);
  const orderId = text(request.data?.orderId, 128);
  const note = text(request.data?.note, 500);
  if (note.length < 10) throw new HttpsError("invalid-argument", "Describe the problem in a sentence or two");
  const images = returnPhotos(request.data?.images, orderId, uid);
  const order = await transition(orderId, (o, nowMs) => {
    assertSeller(o, uid);
    assertStatus(o, ["return_shipped"], "report a problem with this return");
    return disputedFields(o, nowMs, "return_problem", note, images, uid);
  });
  await escalate(order, orderId, "The seller reported a problem with the returned item", note);
  return {success: true};
});

// ----------------------------------------------------------------------------- scheduler steps

/**
 * The return window closed with no return (or the buyer never sent an accepted one back): pay the seller.
 * @param {string} orderId The order.
 * @param {"return_window_closed" | "return_lapsed"} reason Which deadline.
 * @param {number} nowMs Now.
 * @return {Promise<boolean>} Whether it was released.
 */
export async function releaseAfterDeadline(orderId: string, reason: "return_window_closed" | "return_lapsed", nowMs: number): Promise<boolean> {
  const status = reason === "return_window_closed" ? "delivered" : "return_accepted";
  const field = reason === "return_window_closed" ? "returnWindowEndsAt" : "returnSendBy";
  const r = await releaseHeldOrder(orderId, reason, [status], (o) => {
    if ((ms(o[field]) ?? Infinity) > nowMs) throw new Error(MOVED_ON);
    return reason === "return_lapsed" ? {"returnRequest.status": "lapsed", "returnSendBy": null} : {};
  }).catch((e) => (e?.message === MOVED_ON ? null : Promise.reject(e)));
  if (!r) return false;
  await tellEscrowReleased(r.order, orderId, r.payout, false);
  if (reason === "return_lapsed") {
    await tell(String(r.order.buyerId), orderId, "Return closed",
      `You didn't mark order #${labelOf(r.order, orderId)} as sent back in time, so the return closed and the seller was paid.`,
      "buyer", "marketplace_return_lapsed");
  }
  return true;
}

/**
 * The seller didn't answer a return request in time: it's accepted.
 * @param {string} orderId The order.
 * @param {number} nowMs Now.
 * @param {ReturnSettings} settings The settings.
 * @return {Promise<boolean>} Whether it was accepted.
 */
export async function autoAcceptReturn(orderId: string, nowMs: number, settings: ReturnSettings): Promise<boolean> {
  const ref = db().collection(ORDERS).doc(orderId);
  const order = await db().runTransaction(async (t) => {
    const o = (await t.get(ref)).data();
    if (!o || o.deliveryStatus !== "return_requested" || o.paymentStatus !== "escrow_held" || (ms(o.returnRespondBy) ?? Infinity) > nowMs) return null;
    t.update(ref, {...acceptedFields(o, nowMs, settings, "system", ""), updatedAt: admin.firestore.FieldValue.serverTimestamp()});
    return o;
  });
  if (!order) return false;
  await tellReturnAccepted(order, orderId, sendByFrom(nowMs, settings), "", true);
  await tell(String(order.providerId), orderId, "Return accepted automatically",
    `You didn't answer the return request on order #${labelOf(order, orderId)} in time, so it was accepted. The buyer will send it back.`,
    "seller", "marketplace_return_accepted");
  return true;
}

/**
 * The seller didn't confirm a return arrived in time: the buyer is refunded.
 * @param {string} orderId The order.
 * @param {number} nowMs Now.
 * @return {Promise<boolean>} Whether it was refunded.
 */
export async function autoRefundReturn(orderId: string, nowMs: number): Promise<boolean> {
  const r = await refundReturnedOrder(orderId, "system", undefined, (o) => {
    if ((ms(o.returnReceiveBy) ?? Infinity) > nowMs) throw new Error(MOVED_ON);
  }, false).catch((e) => (e?.message === MOVED_ON ? null : Promise.reject(e)));
  return !!r && !r.skipped;
}

/**
 * After a good review: the buyer is happy, so the seller is paid now (spec 0009:
 * a review releases early). Only from "delivered"; a return in progress stays.
 * @param {string} orderId The order.
 * @return {Promise<boolean>} Whether it released.
 */
export async function releaseAfterReview(orderId: string): Promise<boolean> {
  const r = await releaseHeldOrder(orderId, "buyer_reviewed", ["delivered"]);
  if (!r) return false;
  await tellEscrowReleased(r.order, orderId, r.payout, false);
  return true;
}
