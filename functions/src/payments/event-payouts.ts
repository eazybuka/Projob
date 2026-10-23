// =============================================================================
// EVENT ORGANISER PAYOUTS
//
// Ticket money waits in escrow until the event has ended. Then each paid
// ticket order settles: escrow → organiser's pending earnings (the ticket
// subtotal, held 48 hours like every payout) + the platform fee + VAT.
// =============================================================================

import {FieldValue, Firestore, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {PLATFORM_ACCOUNTS, providerPendingAccount} from "./ledger/index.js";
import {recordEarningsHold} from "./holds.js";
import {EntryBuilder, escrowAccountFor, moveMoney, toKobo} from "./wallets.js";

/** Events that ended longer ago than this are left for an admin. */
const SETTLE_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Settle one paid ticket order to its organiser. Safe to call twice.
 * @param {Firestore} db The Firestore instance.
 * @param {string} orderId The eventOrders document id.
 * @return {Promise<boolean>} Whether this call settled it.
 */
export async function settleEventOrder(db: Firestore, orderId: string): Promise<boolean> {
  const ref = db.collection("eventOrders").doc(orderId);
  return db.runTransaction(async (t) => {
    const order = (await t.get(ref)).data();
    if (!order || order.paymentStatus !== "paid" || order.payoutStatus === "settled") return false;
    // Being refunded (event cancelled): the money goes back to the buyer, never to the organiser.
    if (order.refundStatus) return false;

    const organiserId = String(order.providerId || "");
    const totalKobo = toKobo(order.grandTotal);
    const vatKobo = Math.min(toKobo(order.vat), totalKobo);
    const feeKobo = Math.min(toKobo(order.platformFee), totalKobo - vatKobo);
    const payoutKobo = organiserId ? totalKobo - vatKobo - feeKobo : 0;
    const payoutNaira = payoutKobo / 100;
    const journalId = `event_order:${orderId}:settle`;

    if (totalKobo > 0) {
      const builder = new EntryBuilder()
        .debit(escrowAccountFor(order), totalKobo)
        .credit(PLATFORM_ACCOUNTS.vatPayable.accountId, vatKobo)
        .credit(PLATFORM_ACCOUNTS.commissionRevenue.accountId, totalKobo - vatKobo - payoutKobo);
      if (payoutKobo > 0) builder.credit(providerPendingAccount(organiserId), payoutKobo);
      await moveMoney(db, t, {
        journalId,
        type: "event_settlement",
        description: `Ticket sales for ${order.eventTitle || order.eventId} (order ${orderId})`,
        entries: builder.entries,
        actor: {type: "system", id: "settleEventPayouts"},
        refs: {orderId, eventId: String(order.eventId || "")},
        wallets: payoutKobo > 0 ? [{
          uid: organiserId,
          counters: {heldEarnings: payoutNaira, totalEarnings: payoutNaira},
          record: {
            type: "event_payout",
            title: `Ticket sales: ${order.eventTitle || "Event"}`,
            description: `${order.totalQuantity || 1} ticket(s), held for 48 hours`,
            orderId,
            amount: payoutNaira,
            direction: "credit",
          },
        }] : [],
      });
      if (payoutKobo > 0) {
        recordEarningsHold(db, t, {
          journalId,
          providerId: organiserId,
          amountNaira: payoutNaira,
          orderId,
          description: `Ticket sales: ${order.eventTitle || "Event"}`,
        });
      }
    }

    t.update(ref, {
      payoutStatus: "settled",
      payoutAmount: payoutNaira,
      settlementJournalId: totalKobo > 0 ? journalId : null,
      settledAt: FieldValue.serverTimestamp(),
    });
    return totalKobo > 0;
  });
}

/**
 * Settle every paid ticket order for events that have ended (within the last 30 days).
 * @param {Firestore} db The Firestore instance.
 * @param {number} nowMs The current time.
 * @return {Promise<number>} How many orders were settled.
 */
export async function settleEndedEvents(db: Firestore, nowMs = Date.now()): Promise<number> {
  const ended = await db.collection("events")
    .where("endDateTime", "<=", new Date(nowMs).toISOString())
    .where("endDateTime", ">=", new Date(nowMs - SETTLE_LOOKBACK_MS).toISOString())
    .get();
  let settled = 0;
  for (const event of ended.docs) {
    if (event.data().ticketPayoutsSettledAt) continue;
    if (event.data().status === "cancelled") continue; // refunded instead (event-refunds.ts)
    const orders = await db.collection("eventOrders")
      .where("eventId", "==", event.id)
      .where("paymentStatus", "==", "paid")
      .get();
    let allDone = true;
    for (const order of orders.docs) {
      try {
        if (await settleEventOrder(db, order.id)) settled++;
      } catch (err) {
        allDone = false;
        logger.error(`❌ Could not settle ticket order ${order.id}:`, err);
      }
    }
    if (allDone) await event.ref.update({ticketPayoutsSettledAt: FieldValue.serverTimestamp()});
  }
  return settled;
}

export const settleEventPayouts = onSchedule(
  {schedule: "every 60 minutes", timeZone: "Africa/Lagos", region: "us-central1", maxInstances: 1},
  async () => {
    const settled = await settleEndedEvents(getFirestore());
    if (settled) logger.log(`🎟️ Settled ${settled} ticket order(s) to organisers`);
  }
);
