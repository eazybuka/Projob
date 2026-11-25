import * as crypto from "crypto";
import {marketplacePlatformFee} from "../shared/pricing.js";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import axios from "axios";
import {onCall} from "firebase-functions/https";
import {HttpsError} from "firebase-functions/v2/https";
import {
  LEDGER_COLLECTIONS, PLATFORM_ACCOUNTS, postJournal, promoterPendingAccount, providerPendingAccount, userWalletAccount,
} from "./ledger/index.js";
import {EntryBuilder, WalletLeg, escrowAccountFor, moveMoney, toKobo} from "./wallets.js";
import {EARNING_HOLDS, recordEarningsHold} from "./holds.js";
import {PaymentFlaggedError, PurposeHandler, chargeLedgerEntries, fulfillPayment, purposeOf, registerPurposeHandler} from "./fulfillment.js";
import {newPaymentReference} from "./paystack/client.js";
import {resolveCallbackUrl} from "./callback-url.js";
import {guardMoneyCall, verifyAdminAuth} from "./guards.js";
import {
  Destination, ShippingLine, ShippingProfile, SellerShippingQuote, loadShippingReference, profileFromDoc, profilesQuery,
  quoteSellerShipping, resolveDestination, shippingLineOf,
} from "./shipping.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {HOT_OPTIONS} from "../options.js";
import {naira, sendUserEmail} from "../shared/email.js";
import {PROMO_CODES, PromoCode, allocatePromoDiscount, commissionFor, loadPromoCode, normaliseCode} from "./promo-codes.js";
import {PROMO_CAMPAIGNS} from "../promoters/campaigns.js";
import {loadPromoterSettings} from "../promoters/profiles.js";
import {FLASH_SALES, isSaleLive, releaseFlashSaleUnits, saleUnitPrice} from "./flash-sales.js";
import {startProductCardRefund} from "./marketplace-card-refunds.js";
import {OPEN_STATUSES, loadOrderSettings, placedFields} from "./order-rules.js";
import {historyEntry, refundUndeliveredOrder} from "./order-refunds.js";
import {
  RETURN_STATUSES, ReturnSettings, loadReturnSettings, payoutHoldMs, productReturnable, windowEndsAt,
} from "./return-rules.js";
import {
  AWAITING_TEAM, TeamPlan, finishTeamPlan, loadTeamBuySettings, planTeamCheckout, planTeamPayment, stageTeamCheckout,
  stageTeamPayment, stageTeamPlaceReleased, tellTeamComplete,
} from "./team-buys.js";
import {assertMinOrder, loadMinOrderAmount} from "./checkout-minimum.js";
import {REWARD_CREDITS, allocateCredit, creditToUse, loadReferralSettings, stageCreditRestore} from "../referrals.js";
import {
  PROMO_ATTRIBUTIONS, hasPromoter, stageAttributionClawedBack, stageAttributionHeld, stageAttributionPaid, stageAttributionReversed,
} from "../promoters/attribution.js";

// Firestore, resolved when called: index.ts initialises the app after these imports load.
const db = () => admin.firestore();


// =============================================================================
// MARKETPLACE — server-side checkout and escrow
//
// Every marketplace money movement runs here: the browser can no longer write
// wallets, product prices or product_orders payment fields (see
// db().rules). Escrow payout = what the buyer actually paid (after any
// coupon), so a discount can never pay the seller more than was collected.
// =============================================================================

const DELIVERY_PIN_MAX_ATTEMPTS = 5;

/**
 * @param {string} sellerName Who can't deliver.
 * @param {string} state Where the buyer wants it.
 * @param {SellerShippingQuote} quote The failed quote.
 * @return {string} What to tell the buyer.
 */
function notDeliveredMessage(sellerName: string, state: string, quote: SellerShippingQuote): string {
  if (!quote.available && quote.reason === "unknown_destination") {
    return `We couldn't recognise the delivery state "${state}". Please choose a state from the list.`;
  }
  return `${sellerName} doesn't deliver to ${state || "your location"}. Remove their items or choose pickup.`;
}

/** Why escrow was released: who did it (for history) and what happened. */
const RELEASE_NOTES: Record<string, {by: "buyer" | "seller" | "system"; note: string}> = {
  buyer_confirmed: {by: "buyer", note: "The buyer confirmed delivery"},
  delivery_pin_verified: {by: "seller", note: "Delivery PIN verified"},
  auto_completed: {by: "system", note: "Completed automatically: the buyer didn't respond to the delivery"},
  // Returns window (spec 0009 Phase 3): the money was held since delivery.
  buyer_kept: {by: "buyer", note: "The buyer is keeping the item"},
  buyer_reviewed: {by: "buyer", note: "The buyer left a review"},
  return_window_closed: {by: "system", note: "The return window closed"},
  return_lapsed: {by: "system", note: "The buyer didn't send the return back in time"},
};

/**
 * Release a paid product order's escrow on delivery, in one journal:
 *   escrow (what the buyer paid) + any platform-funded discount
 *     → the platform's fee + the promoter's commission + the seller's payout.
 * The seller's payout and the promoter's commission are each held 48 hours
 * (the seller's counted from delivery when the order sat through a return window).
 * Payout = paid − fee − commission (+ the discount, when EazyBuka funded it),
 * so it can never be more than was collected plus EazyBuka's own top-up.
 * Call it inside a transaction after its reads and before its writes.
 * @param {FirebaseFirestore.Transaction} t The running transaction.
 * @param {FirebaseFirestore.DocumentReference} orderRef The product order.
 * @param {any} order The order data read in this transaction.
 * @param {string} reason Who released it: a RELEASE_NOTES key or "admin:<uid>".
 * @return {Promise<number>} The amount credited to the seller.
 */
export async function stageProductEscrowRelease(
  t: FirebaseFirestore.Transaction,
  orderRef: FirebaseFirestore.DocumentReference,
  order: any,
  reason: string
): Promise<number> {
  const totalKobo = toKobo(order.totalAmount);
  const feeKobo = Math.min(toKobo(order.platformFee), totalKobo);
  const promoterId = hasPromoter(order) ? String(order.promoterId) : null;
  const commissionKobo = promoterId ? Math.min(toKobo(order.commissionAmount), totalKobo - feeKobo) : 0;
  const topUpKobo = order.discountFundedBy === "platform" ? toKobo(order.discountAmount) : 0;
  // EazyBuka credit the buyer spent (spec 0009): the seller still gets full price, from what EazyBuka owes in credit.
  const creditKobo = toKobo(order.creditAmount);
  const payoutKobo = Math.max(0, totalKobo + topUpKobo + creditKobo - feeKobo - commissionKobo);
  const payoutAmount = payoutKobo / 100;
  const commissionAmount = commissionKobo / 100;
  const journalId = `product_order:${orderRef.id}:release`;
  const adminId = reason.startsWith("admin:") ? reason.slice("admin:".length) : null;
  const orderLabel = order.orderNumber || orderRef.id.slice(-6).toUpperCase();
  // Plain read (not part of the transaction): the admin's promoter hold length.
  const promoterHoldHours = commissionKobo > 0 ? (await loadPromoterSettings(db())).holdHours : 0;
  // After a return window the money has been held since delivery: the 48 hours count from then.
  const deliveredMs = typeof order.deliveredAt?.toMillis === "function" ? order.deliveredAt.toMillis() : null;
  const sellerHoldMs = payoutHoldMs(deliveredMs, Date.now());
  const sellerHoldText = sellerHoldMs <= 0 ? "available now" : sellerHoldMs < 47 * 60 * 60 * 1000 ?
    `held for ${Math.max(1, Math.ceil(sellerHoldMs / 3_600_000))} more hours` : "held for 48 hours";

  if (totalKobo + topUpKobo + creditKobo > 0) {
    const builder = new EntryBuilder();
    if (totalKobo > 0) builder.debit(escrowAccountFor(order), totalKobo);
    if (topUpKobo > 0) builder.debit(PLATFORM_ACCOUNTS.marketingExpense.accountId, topUpKobo);
    if (creditKobo > 0) builder.debit(PLATFORM_ACCOUNTS.customerCredit.accountId, creditKobo);
    if (feeKobo > 0) builder.credit(PLATFORM_ACCOUNTS.commissionRevenue.accountId, feeKobo);
    if (commissionKobo > 0 && promoterId) builder.credit(promoterPendingAccount(promoterId), commissionKobo);
    if (payoutKobo > 0) builder.credit(providerPendingAccount(order.providerId), payoutKobo);

    const wallets: WalletLeg[] = [];
    if (payoutKobo > 0) {
      wallets.push({
        uid: order.providerId,
        counters: {heldEarnings: payoutAmount, totalEarnings: payoutAmount},
        record: {
          type: "marketplace_payout",
          title: `Marketplace Sale #${orderLabel}`,
          description: "Escrow released for completed marketplace order" +
            (feeKobo > 0 ? `, after the ₦${(feeKobo / 100).toLocaleString("en-NG")} EazyBuka fee (5%)` : "") +
            (commissionKobo > 0 ? `${feeKobo > 0 ? " and" : ", after"} ₦${commissionAmount.toLocaleString("en-NG")} promoter commission` : "") +
            `; ${sellerHoldText}`,
          orderId: orderRef.id,
          amount: payoutAmount,
          direction: "credit",
          reason,
        },
      });
    }
    if (commissionKobo > 0 && promoterId) {
      wallets.push({
        uid: promoterId,
        counters: {heldEarnings: commissionAmount, totalEarnings: commissionAmount},
        record: {
          type: "promoter_commission",
          title: `Commission: Order #${orderLabel}`,
          description: `Your code ${order.couponCode || ""} sold this order; held for ${promoterHoldHours} hours`.replace("  ", " "),
          orderId: orderRef.id,
          amount: commissionAmount,
          direction: "credit",
          reason,
        },
      });
    }

    await moveMoney(db(), t, {
      journalId,
      type: "marketplace_settlement",
      description: `Marketplace order ${order.orderNumber || orderRef.id} delivered`,
      entries: builder.entries,
      actor: adminId ? {type: "admin", id: adminId} : {type: "system", id: reason},
      reason: adminId ? "Admin released escrow to the seller" : undefined,
      refs: {orderId: orderRef.id},
      wallets,
    });
    if (payoutKobo > 0) {
      recordEarningsHold(db(), t, {
        journalId,
        providerId: order.providerId,
        amountNaira: payoutAmount,
        orderId: orderRef.id,
        description: `Marketplace sale #${orderLabel}`,
        holdMs: sellerHoldMs,
      });
    }
    if (commissionKobo > 0 && promoterId) {
      recordEarningsHold(db(), t, {
        journalId,
        holdId: `${journalId}:promoter`,
        providerId: promoterId,
        holderType: "promoter",
        holdMs: promoterHoldHours * 60 * 60 * 1000,
        campaignId: String(order.campaignId),
        amountNaira: commissionAmount,
        orderId: orderRef.id,
        description: `Promoter commission, order #${orderLabel}`,
      });
    }
  }
  stageAttributionHeld(t, orderRef.id, order, journalId);

  t.update(orderRef, {
    deliveryStatus: "completed",
    paymentStatus: "escrow_released",
    payoutAmount,
    commissionPaidOut: commissionAmount,
    escrowReleasedBy: reason,
    settlementJournalId: journalId,
    completedAt: admin.firestore.FieldValue.serverTimestamp(),
    // The order's deadlines are over (spec 0009 lifecycle).
    reminderAt: null,
    reminderKind: null,
    cancelRespondBy: null,
    history: historyEntry("completed", adminId ? "admin" : RELEASE_NOTES[reason]?.by || "system",
      adminId ? "Released by EazyBuka support" : RELEASE_NOTES[reason]?.note || reason, adminId || undefined),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  return payoutAmount;
}


/** What a delivery did: paid the seller (returns off), or opened the return window. */
export interface DeliveryOutcome {
  released: boolean;
  /** What the seller was credited (0 while the window is open). */
  payout: number;
  /** When the return window closes (null when the seller was paid at once). */
  windowEndsAt: number | null;
}

/**
 * The items reached the buyer (PIN, the buyer's confirmation, or the 72h auto-complete).
 * With returns on (spec 0009 Phase 3), the order waits in "delivered" with the money
 * still in escrow until the return window closes; with returns off it releases now.
 * Call it inside a transaction after its reads and before its writes.
 * @param {FirebaseFirestore.Transaction} t The running transaction.
 * @param {FirebaseFirestore.DocumentReference} orderRef The product order.
 * @param {any} order The order data read in this transaction.
 * @param {string} reason "buyer_confirmed", "delivery_pin_verified" or "auto_completed".
 * @param {ReturnSettings} returns The return settings (loaded before the transaction).
 * @return {Promise<DeliveryOutcome>} What happened.
 */
export async function stageOrderDelivered(
  t: FirebaseFirestore.Transaction,
  orderRef: FirebaseFirestore.DocumentReference,
  order: any,
  reason: "buyer_confirmed" | "delivery_pin_verified" | "auto_completed",
  returns: ReturnSettings
): Promise<DeliveryOutcome> {
  if (returns.windowDays <= 0) {
    return {released: true, payout: await stageProductEscrowRelease(t, orderRef, order, reason), windowEndsAt: null};
  }
  const nowMs = Date.now();
  const claimedMs = typeof order.deliveryClaimedAt?.toMillis === "function" ? order.deliveryClaimedAt.toMillis() : null;
  const handedOver = Math.min(claimedMs ?? nowMs, nowMs);
  const endsAt = windowEndsAt(handedOver, nowMs, returns);
  const reminder = endsAt - DAY_MS > nowMs ? endsAt - DAY_MS : null;
  const at = admin.firestore.Timestamp.fromMillis;
  t.update(orderRef, {
    deliveryStatus: "delivered",
    deliveredAt: at(handedOver),
    deliveredBy: reason,
    returnWindowEndsAt: at(endsAt),
    // One timer per order: the buyer's reminder a day before the window closes.
    reminderAt: reminder ? at(reminder) : null,
    reminderKind: reminder ? "return_window_1d" : null,
    cancelRespondBy: null,
    history: historyEntry("delivered", RELEASE_NOTES[reason].by,
      `${RELEASE_NOTES[reason].note}. The seller is paid when the return window closes`),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return {released: false, payout: 0, windowEndsAt: endsAt};
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * @param {number} at A time.
 * @return {string} "Thu 26 Nov" in Lagos.
 */
function dayOf(at: number): string {
  return new Date(at).toLocaleDateString("en-NG", {weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos"});
}

/**
 * Tell both sides what a delivery did: the seller was paid, or the return window opened.
 * Never throws.
 * @param {FirebaseFirestore.DocumentData} order The order before the step.
 * @param {string} orderId The order id.
 * @param {DeliveryOutcome} d What stageOrderDelivered did.
 * @param {boolean} tellBuyer Whether the buyer needs telling (not when they confirmed it themselves).
 */
export async function tellDelivered(order: FirebaseFirestore.DocumentData, orderId: string, d: DeliveryOutcome, tellBuyer: boolean): Promise<void> {
  if (d.released) {
    await tellEscrowReleased(order, orderId, d.payout, tellBuyer);
    return;
  }
  const label = order.orderNumber || orderId.slice(-6).toUpperCase();
  const ends = dayOf(d.windowEndsAt as number);
  await sendInAppNotificationAndPush(String(order.providerId), {
    title: "📦 Order delivered",
    body: `Order #${label} was delivered. Your payment is released on ${ends}, when the buyer's return window closes (sooner if they keep it).`,
    category: "order", type: "marketplace_order_delivered", link: "/marketplace/orders",
    data: {orderId, type: "marketplace_order_delivered"},
  }).catch((e) => logger.warn("Seller delivered notification error:", e));
  if (tellBuyer) {
    await sendInAppNotificationAndPush(String(order.buyerId), {
      title: "✅ Order delivered",
      body: `Order #${label} was delivered. Something wrong? You can return it until ${ends}. Happy with it? Tap "Keep item" or leave a review.`,
      category: "order", type: "marketplace_order_delivered", link: `/order/product/${orderId}`,
      data: {orderId, type: "marketplace_order_delivered"},
    }).catch((e) => logger.warn("Buyer delivered notification error:", e));
  }
}

/**
 * A checkout was paid: tell the buyer (app + email receipt) and, unless the
 * caller already has, each seller. Reads the orders after commit. Never throws.
 * @param {string} buyerId The buyer.
 * @param {string[]} orderIds The checkout's orders (one per seller).
 * @param {boolean} tellSellers Whether to tell the sellers here.
 */
async function tellCheckoutPaid(buyerId: string, orderIds: string[], tellSellers: boolean): Promise<void> {
  try {
    const snaps = await db().getAll(...orderIds.map((id) => db().collection("product_orders").doc(id)));
    const orders = snaps.map((s) => ({id: s.id, ...(s.data() || {})} as FirebaseFirestore.DocumentData));
    const total = orders.reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);
    const label = String(orders[0]?.orderNumber || orderIds[0].slice(-6).toUpperCase()).replace(/-\d+$/, "");
    if (tellSellers) {
      for (const o of orders) {
        await sendInAppNotificationAndPush(String(o.providerId), {
          title: "🛍️ New Paid Order!",
          body: `Order #${o.orderNumber} has been paid. Prepare the items for dispatch.`,
          category: "order", type: "marketplace_order_paid", link: "/marketplace/orders",
          data: {type: "marketplace_order_paid", orderNumber: String(o.orderNumber || "")},
        }).catch((e) => logger.warn("Seller order notification error:", e));
        // And by email: the seller has to act (pack and dispatch), so it shouldn't wait for them
        // to open the app.
        const items = (Array.isArray(o.items) ? o.items : []) as Array<{title?: string; productTitle?: string; quantity?: number}>;
        const delivery = o.deliveryOption === "pickup" ? "Buyer collects (pickup)" :
          [o.shippingAddress?.city, o.shippingAddress?.state].filter(Boolean).join(", ") || "Delivery";
        await sendUserEmail(String(o.providerId), {
          subject: `New paid order: #${o.orderNumber}`,
          title: "You have a new paid order",
          emoji: "",
          paragraphs: [
            "A buyer has paid for an order. The money is held in escrow and comes to you once the buyer confirms delivery.",
            "Pack the items and mark the order as dispatched in your EazyBuka seller app.",
          ],
          details: [
            ["Order", `#${o.orderNumber}`],
            ...items.slice(0, 5).map((it) => [String(it.title || it.productTitle || "Item"), `× ${Number(it.quantity) || 1}`] as [string, string]),
            ["Order total", naira(Number(o.totalAmount) || 0)],
            ["Delivery", delivery],
          ],
          cta: {label: "View the order", path: "/marketplace/orders", app: "provider"},
        });
      }
    }
    await sendInAppNotificationAndPush(buyerId, {
      title: "🛍️ Order placed",
      body: `Your payment of ${naira(total)} is held safely until you confirm delivery.` +
        (orders.length > 1 ? ` Your items come from ${orders.length} sellers, as separate orders.` : ""),
      category: "order", type: "marketplace_order_placed", link: `/order/product/${orderIds[0]}`,
      data: {type: "marketplace_order_placed", orderId: orderIds[0]},
    }).catch((e) => logger.warn("Buyer order notification error:", e));
    await sendUserEmail(buyerId, {
      subject: `Order confirmed: #${label}`,
      title: "Order confirmed",
      emoji: "🛍️",
      paragraphs: [
        `Thanks for your order. Your payment of ${naira(total)} is held in escrow and only goes to the seller once you confirm delivery.`,
        "Give your delivery PIN to the seller or rider only when you have the items.",
      ],
      details: orders.flatMap((o) => [
        [`Order #${o.orderNumber}`, `${o.providerName || "Seller"} · ${naira(Number(o.totalAmount) || 0)}`] as [string, string],
      ]),
      cta: {label: "Track your order", path: `/order/product/${orderIds[0]}`, app: "user"},
    });
  } catch (e) {
    logger.warn(`Checkout notifications for ${orderIds.join(",")} failed:`, e);
  }
}

/**
 * Escrow was released to the seller (PIN at handover, or support's decision):
 * tell the buyer the order is complete and the seller they've been paid.
 * @param {FirebaseFirestore.DocumentData} order The order (buyerId, providerId, orderNumber).
 * @param {string} orderId The order id.
 * @param {number} payoutAmount What the seller was credited.
 * @param {boolean} tellBuyer Whether to tell the buyer too.
 */
export async function tellEscrowReleased(order: FirebaseFirestore.DocumentData, orderId: string, payoutAmount: number, tellBuyer = true): Promise<void> {
  const label = order.orderNumber || orderId.slice(-6).toUpperCase();
  await sendInAppNotificationAndPush(String(order.providerId), {
    title: "💰 Marketplace Payout Credited!",
    body: `${naira(payoutAmount)} has been credited to your wallet for order #${label}.`,
    category: "wallet", type: "wallet_payout", link: "/wallet",
    data: {orderId, amount: String(payoutAmount), type: "wallet_payout", click_action: "OPEN_WALLET"},
  }).catch((e) => logger.warn("Marketplace payout notification error:", e));
  if (!tellBuyer) return;
  await sendInAppNotificationAndPush(String(order.buyerId), {
    title: "✅ Order delivered",
    body: `Order #${label} is complete. Enjoy your purchase, and leave a review to help other buyers.`,
    category: "order", type: "marketplace_order_completed", link: `/order/product/${orderId}`,
    data: {orderId, type: "marketplace_order_completed"},
  }).catch((e) => logger.warn("Buyer delivered notification error:", e));
}

/**
 * Place a marketplace order. Prices, stock, coupon and shipping come from the
 * server's own documents; the client only says what it wants to buy.
 */
export const placeProductOrder = onCall(
  {...HOT_OPTIONS, region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"], cors: true},
  async (request) => {
    await guardMoneyCall(request, "payment_init");
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
    const buyerId = request.auth.uid;
    const {items, couponCode, deliveryOption, shippingAddress, paymentMethod, origin} = request.data || {};
    const useCredit = request.data?.useCredit === true;
    // What the buyer was shown; we never charge more than that (prices or a flash sale may have changed).
    const expectedTotal = typeof request.data?.expectedTotal === "number" ? request.data.expectedTotal : null;
    // Team buying ("Team up", spec 0009): one product, no options, no coupon.
    const team = request.data?.team ?? null;

    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
      throw new HttpsError("invalid-argument", "Your order must contain between 1 and 50 items");
    }
    if (paymentMethod !== "wallet" && paymentMethod !== "paystack") {
      throw new HttpsError("invalid-argument", "Unsupported payment method");
    }
    const isDelivery = deliveryOption === "standard_delivery";
    const address = {
      fullName: String(shippingAddress?.fullName || "").trim(),
      phone: String(shippingAddress?.phone || "").trim(),
      street: String(shippingAddress?.street || "").trim(),
      city: String(shippingAddress?.city || "").trim(),
      state: String(shippingAddress?.state || "").trim(),
    };
    if (!address.fullName || !address.phone || (isDelivery && !address.street)) {
      throw new HttpsError("invalid-argument", "Please fill in all recipient and delivery fields");
    }

    // Shipping reference data is admin-managed and rarely changes, so it's
    // read outside the transaction; each seller's profiles are read inside.
    const shippingRef = isDelivery ? await loadShippingReference(db()) : null;
    const destination: Destination | null = shippingRef ?
      resolveDestination(shippingRef.regions, {...address, stateCode: shippingAddress?.stateCode, cityId: shippingAddress?.cityId}) :
      null;

    const wanted = items.map((i: any) => ({
      productId: String(i?.productId || ""),
      variantId: i?.variantId ? String(i.variantId) : null,
      quantity: Number(i?.quantity) || 1,
    }));
    if (wanted.some((i) => !i.productId || !Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 100)) {
      throw new HttpsError("invalid-argument", "Invalid product or quantity in order");
    }

    // Resolve the code before the transaction; it isn't a hot document.
    // Only admin-managed codes exist; there are no built-in ones.
    if (team) {
      if (wanted.length !== 1 || wanted[0].variantId) throw new HttpsError("invalid-argument", "A team order is for one product without options");
      // Each member buys one unit at the team price; more would undercut the regular price on a single place.
      if (wanted[0].quantity !== 1) throw new HttpsError("invalid-argument", "A team order is for one unit; each team member buys their own");
      if (normaliseCode(couponCode)) throw new HttpsError("invalid-argument", "Coupons can't be used with a team price");
    }
    const teamSettings = team ? await loadTeamBuySettings(db()) : null;
    // The minimum checkout (spec 0009) covers cart checkouts; team orders are exempt.
    const minOrderAmount = team ? 0 : await loadMinOrderAmount(db());
    // Paid orders start the seller's 24h to accept (spec 0009 lifecycle).
    const orderSettings = await loadOrderSettings(db());
    // Each line keeps whether it can be returned for a change of mind (spec 0009 returns).
    const returnSettings = await loadReturnSettings(db());
    const coupon: PromoCode | null = normaliseCode(couponCode) ? await loadPromoCode(db(), couponCode, buyerId) : null;

    const buyerDoc = await db().collection("users").doc(buyerId).get();
    const buyerEmail = buyerDoc.data()?.email || request.auth.token?.email || "";

    const walletRef = db().collection("wallets").doc(buyerId);
    // One checkout may become several seller orders, paid with one wallet debit.
    const checkoutId = db().collection("product_orders").doc().id;
    const checkoutNumber = `PRD-${Date.now().toString().slice(-6)}`;
    // Card checkouts get a Paystack reference; the orders wait for the webhook.
    const paymentReference = paymentMethod === "paystack" ? newPaymentReference("mkt") : `prod_${checkoutId}`;
    if (paymentMethod === "paystack" && !buyerEmail) {
      throw new HttpsError("failed-precondition", "Add an email address to your profile to pay by card");
    }
    let totalAmount = 0;
    let orderIds: string[] = [];
    let creditUsed = 0;
    let teamPlan: TeamPlan | null = null;
    // The credit limit is admin-set; read outside the transaction (cached).
    const maxCreditPercent = useCredit ? (await loadReferralSettings(db())).maxCreditPercent : 0;
    const creditRef = db().collection(REWARD_CREDITS).doc(buyerId);

    await db().runTransaction(async (t) => {
      // ---- reads ----
      const productRefs = wanted.map((i) => db().collection("products").doc(i.productId));
      const productSnaps = await Promise.all(productRefs.map((r) => t.get(r)));
      const walletSnap = paymentMethod === "wallet" ? await t.get(walletRef) : null;
      const creditBalance = useCredit ? Number((await t.get(creditRef)).data()?.balance) || 0 : 0;

      // Flash sales on these products, read in the transaction so the units left are current.
      const nowMs = Date.now();
      const saleIds = [...new Set(productSnaps.map((snap) => snap.data()?.flashSale?.id).filter(Boolean).map(String))];
      const saleSnaps = await Promise.all(saleIds.map((id) => t.get(db().collection(FLASH_SALES).doc(id))));
      const sales = new Map(saleSnaps.filter((snap) => snap.exists).map((snap) => [snap.id, {id: snap.id, ...snap.data()}]));
      const unitsByProduct = new Map<string, number>();
      for (const w of wanted) unitsByProduct.set(w.productId, (unitsByProduct.get(w.productId) || 0) + w.quantity);
      const saleUnits = new Map<string, number>();
      if (team && teamSettings) {
        const p0 = productSnaps[0]?.data();
        if (!p0) throw new HttpsError("not-found", "A product in your cart no longer exists");
        teamPlan = await planTeamCheckout(db(), t, team, buyerId, wanted[0].productId, p0, teamSettings, nowMs);
      }

      const lines = wanted.map((w, idx) => {
        const snap = productSnaps[idx];
        const p = snap?.data();
        if (!snap || !p) throw new HttpsError("not-found", "A product in your cart no longer exists");
        if (["draft", "suspended", "archived"].includes(p.status)) {
          throw new HttpsError("failed-precondition", `"${p.title || "A product"}" is not available for purchase`);
        }
        if (p.providerId === buyerId) throw new HttpsError("failed-precondition", "You cannot buy your own product");
        const variant = w.variantId && Array.isArray(p.variants) ? p.variants.find((v: any) => v.id === w.variantId) : null;
        if (w.variantId && !variant) throw new HttpsError("not-found", `Selected option for "${p.title}" no longer exists`);
        const sale = !variant && p.flashSale?.id ? sales.get(String(p.flashSale.id)) || null : null;
        const priced = teamPlan ?
          {unitPrice: teamPlan.price, flashSaleId: null} :
          variant ?
            {unitPrice: Number(variant.price) || 0, flashSaleId: null} :
            saleUnitPrice(p, sale, unitsByProduct.get(w.productId) || w.quantity, nowMs);
        const unitPrice = priced.unitPrice;
        if (priced.flashSaleId) saleUnits.set(priced.flashSaleId, (saleUnits.get(priced.flashSaleId) || 0) + w.quantity);
        const stock = Number(variant ? variant.stock : p.stock);
        if (unitPrice <= 0) throw new HttpsError("failed-precondition", `"${p.title}" has no valid price`);
        if (!Number.isNaN(stock) && stock < w.quantity) {
          throw new HttpsError("failed-precondition", `Only ${Math.max(0, stock)} of "${p.title}" left in stock`);
        }
        return {
          ref: snap.ref,
          product: p,
          item: {
            productId: snap.id,
            title: p.title || "",
            thumbnailUrl: p.thumbnailUrl || "",
            variantId: variant?.id || null,
            variantTitle: variant?.title || null,
            quantity: w.quantity,
            unitPrice,
            totalPrice: unitPrice * w.quantity,
            // Set when the flash sale price applied: its units are counted on flash_sales/{id}.
            flashSaleId: priced.flashSaleId,
            regularPrice: priced.flashSaleId ? Number(p.price) || unitPrice : null,
            providerId: p.providerId,
            providerName: p.providerName || "",
            returnable: productReturnable(p, returnSettings),
          },
        };
      });

      // Checked on the server's prices (flash sales included), before coupons, credit and delivery.
      assertMinOrder(lines.reduce((sum, l) => sum + l.item.totalPrice, 0), minOrderAmount);

      // One order per seller: each seller is paid only for their own items and
      // confirms their own delivery. The code's discount comes off only the
      // sellers (and products) it covers.
      const groups = new Map<string, typeof lines>();
      for (const l of lines) {
        const key = l.product.providerId;
        groups.set(key, [...(groups.get(key) || []), l]);
      }

      const allocation = coupon ? allocatePromoDiscount(coupon, lines.map((l) => l.item)) : null;

      // A code's total uses are counted per paid checkout on its promo_codes
      // document, so the limit holds even when buyers check out at once.
      const codeRef = coupon?.inPromoCodes ? db().collection(PROMO_CODES).doc(coupon.code) : null;
      if (codeRef && coupon?.usageLimit) {
        const usedCount = Number((await t.get(codeRef)).data()?.usedCount) || 0;
        if (usedCount >= coupon.usageLimit) throw new HttpsError("failed-precondition", `Coupon "${coupon.code}" has been used up`);
      }
      const discountBySeller = allocation?.byProvider || new Map<string, number>();

      // A promoter code covers one seller. Its commission comes out of that
      // seller's payout and counts against the campaign's budget, which only
      // paid orders use up (see promo_attributions).
      const promoter = coupon?.promoter || null;
      let commission = 0;
      if (promoter && coupon?.providerId && allocation) {
        const eligible = allocation.eligibleByProvider.get(coupon.providerId) || 0;
        commission = commissionFor(promoter, eligible, discountBySeller.get(coupon.providerId) || 0);
        if (promoter.budgetCap) {
          const stats = (await t.get(db().collection(PROMO_CAMPAIGNS).doc(promoter.campaignId))).data()?.stats || {};
          const committed = (Number(stats.commissionPending) || 0) + (Number(stats.commissionPaid) || 0);
          if (committed + commission > promoter.budgetCap) {
            if (promoter.afterBudget === "reject") throw new HttpsError("failed-precondition", `Coupon "${coupon.code}" has reached its limit`);
            commission = 0;
          }
        }
      }

      const groupList = Array.from(groups.values());
      const profilesBySeller = new Map<string, ShippingProfile[]>();
      if (shippingRef) {
        for (const groupLines of groupList) {
          const providerId = groupLines[0].product.providerId;
          const snap = await t.get(profilesQuery(db(), providerId));
          profilesBySeller.set(providerId, snap.docs.map(profileFromDoc));
        }
      }

      const orders = groupList.map((groupLines, gi) => {
        const subtotal = groupLines.reduce((sum, l) => sum + l.item.totalPrice, 0);
        const discountAmount = discountBySeller.get(groupLines[0].product.providerId) || 0;
        const providerName = groupLines[0].product.providerName || "Verified Provider";
        let shippingFee = 0;
        let shippingQuote = null;
        if (shippingRef) {
          const quote = quoteSellerShipping({
            lines: groupLines.map((l) => shippingLineOf(l.product, l.item.quantity)),
            profiles: profilesBySeller.get(groupLines[0].product.providerId) || [],
            destination,
            zones: shippingRef.zones,
            settings: shippingRef.settings,
            subtotal: subtotal - discountAmount,
          });
          if (!quote.available) throw new HttpsError("failed-precondition", notDeliveredMessage(providerName, address.state, quote));
          shippingFee = quote.fee;
          shippingQuote = quote.snapshot;
        }
        const ref = db().collection("product_orders").doc();
        const promoted = !!promoter && groupLines[0].product.providerId === coupon?.providerId;
        return {
          ref,
          promoted,
          commissionAmount: promoted ? commission : 0,
          promoEligibleSubtotal: promoted ? allocation?.eligibleByProvider.get(coupon?.providerId || "") || 0 : 0,
          orderNumber: groupList.length > 1 ? `${checkoutNumber}-${gi + 1}` : checkoutNumber,
          lines: groupLines,
          providerId: groupLines[0].product.providerId,
          providerName,
          subtotal,
          discountAmount,
          shippingFee,
          shippingQuote,
          totalAmount: subtotal - discountAmount + shippingFee,
          creditAmount: 0,
        };
      });
      // EazyBuka credit comes off what the buyer pays, split over the sellers'
      // orders; each seller is still paid full price on delivery.
      const beforeCredit = orders.reduce((sum, o) => sum + o.totalAmount, 0);
      creditUsed = creditToUse(creditBalance, beforeCredit, maxCreditPercent);
      const creditShares = allocateCredit(orders.map((o) => o.totalAmount), creditUsed);
      orders.forEach((o, i) => {
        o.creditAmount = creditShares[i];
        o.totalAmount -= creditShares[i];
      });
      totalAmount = orders.reduce((sum, o) => sum + o.totalAmount, 0);
      orderIds = orders.map((o) => o.ref.id);
      if (expectedTotal !== null && totalAmount > expectedTotal) {
        throw new HttpsError("failed-precondition",
          `The total is now ₦${totalAmount.toLocaleString("en-NG")}, not the ₦${expectedTotal.toLocaleString("en-NG")} you saw ` +
          "(a price changed or a flash sale ended). Please review your order and try again.");
      }

      const currentBal = Number(walletSnap?.data()?.balance) || 0;
      if (paymentMethod === "wallet" && currentBal < totalAmount) {
        throw new HttpsError("failed-precondition",
          `Insufficient wallet balance. Required: ₦${totalAmount.toLocaleString("en-NG")}, Available: ₦${currentBal.toLocaleString("en-NG")}`);
      }

      // Wallet → escrow; each seller's share is released on delivery.
      const walletJournalId = `checkout:${checkoutId}:wallet_payment`;
      // Credit can cover the whole checkout: then there is nothing to charge.
      const coveredByCredit = totalAmount === 0 && creditUsed > 0;
      // A paid member may fill the team: read the other members' orders now (reads before writes).
      if (teamPlan) await finishTeamPlan(t, teamPlan, paymentMethod === "wallet" || coveredByCredit);
      if (paymentMethod === "wallet" && !coveredByCredit) {
        await moveMoney(db(), t, {
          journalId: walletJournalId,
          type: "marketplace_wallet_payment",
          description: `Wallet payment for marketplace checkout ${checkoutNumber}`,
          entries: new EntryBuilder()
            .debit(userWalletAccount(buyerId), toKobo(totalAmount))
            .credit(PLATFORM_ACCOUNTS.escrow.accountId, toKobo(totalAmount))
            .entries,
          actor: {type: "user", id: buyerId},
          refs: {checkoutId},
          wallets: [{
            uid: buyerId,
            balanceDelta: -totalAmount,
            counters: {totalSpending: totalAmount},
            record: {
              type: "product_purchase",
              title: `Marketplace Order #${checkoutNumber}`,
              description: orders.length > 1 ?
                `Payment for ${orders.length} seller orders, held in escrow until each delivery is confirmed` :
                "Payment held in escrow until delivery is confirmed",
              orderId: orderIds[0],
              orderIds,
              reference: `prod_${checkoutId}`,
            },
          }],
        });
      }

      // ---- writes ----
      const paid = paymentMethod === "wallet" || coveredByCredit;
      if (creditUsed > 0) {
        t.set(creditRef, {
          balance: admin.firestore.FieldValue.increment(-creditUsed),
          lifetimeSpent: admin.firestore.FieldValue.increment(creditUsed),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, {merge: true});
        t.set(creditRef.collection("history").doc(`spent_${checkoutId}`), {
          type: "spent", amount: creditUsed, checkoutId, orderIds,
          description: `Used at checkout ${checkoutNumber}`,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
      for (const o of orders) {
        t.set(o.ref, {
          orderNumber: o.orderNumber,
          checkoutId,
          buyerId,
          buyerName: address.fullName,
          buyerEmail,
          buyerPhone: address.phone,
          providerId: o.providerId,
          providerName: o.providerName,
          items: o.lines.map((l) => l.item),
          subtotal: o.subtotal,
          discountAmount: o.discountAmount,
          // Only the orders the code discounted (or a promoter earns on) carry it.
          couponCode: o.discountAmount > 0 || o.promoted ? coupon?.code || null : null,
          // Platform codes are EazyBuka's marketing, paid to the seller on
          // delivery; a promoter campaign's discount is the seller's own.
          discountFundedBy: o.discountAmount > 0 ? (coupon?.kind === "platform" ? "platform" : "provider") : null,
          promoterId: o.promoted ? promoter?.promoterId : null,
          campaignId: o.promoted ? promoter?.campaignId : null,
          commissionAmount: o.commissionAmount,
          promoEligibleSubtotal: o.promoEligibleSubtotal,
          shippingFee: o.shippingFee,
          shippingQuote: o.shippingQuote,
          // 5%, out of the seller's payout (see marketplacePlatformFee); taken on release.
          platformFee: marketplacePlatformFee(o.subtotal, o.discountAmount > 0 && coupon?.kind !== "platform" ? o.discountAmount : 0),
          totalAmount: o.totalAmount,
          // EazyBuka credit applied to this order (not in totalAmount, which is what the buyer pays).
          creditAmount: o.creditAmount,
          shippingAddress: destination ? {...address, stateCode: destination.stateCode, cityId: destination.cityId} : address,
          deliveryOption: isDelivery ? "standard_delivery" : String(deliveryOption || "pickup"),
          paymentMethod: coveredByCredit ? "credit" : paymentMethod,
          paymentReference,
          paymentStatus: paid ? "escrow_held" : "awaiting_payment",
          ...(paid && !coveredByCredit ? {ledgerJournalId: walletJournalId} : {}),
          // A team order waits until the team is full (the seller can't ship it before then).
          deliveryStatus: teamPlan && !(teamPlan as TeamPlan).completes ? AWAITING_TEAM : "order_placed",
          ...(teamPlan ? {groupBuyId: (teamPlan as TeamPlan).groupRef.id} : {}),
          // Paid and going ahead: the seller's clock starts now. Card checkouts start it when paid.
          ...(paid && !(teamPlan && !(teamPlan as TeamPlan).completes) ? placedFields(nowMs, orderSettings) : {}),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        if (o.promoted && promoter && coupon) {
          t.set(db().collection(PROMO_ATTRIBUTIONS).doc(o.ref.id), {
            orderId: o.ref.id,
            checkoutId,
            code: coupon.code,
            campaignId: promoter.campaignId,
            promoterId: promoter.promoterId,
            providerId: o.providerId,
            buyerId,
            eligibleSubtotal: o.promoEligibleSubtotal,
            discountAmount: o.discountAmount,
            commissionAmount: o.commissionAmount,
            status: "awaiting_payment",
            journalIds: [],
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          if (paid) {
            stageAttributionPaid(t, o.ref.id, {
              promoterId: promoter.promoterId, campaignId: promoter.campaignId, commissionAmount: o.commissionAmount,
              promoEligibleSubtotal: o.promoEligibleSubtotal, discountAmount: o.discountAmount,
            });
          }
        }

        // The delivery PIN is readable by the buyer only (db().rules) —
        // the seller must get it from the buyer at handover.
        t.set(db().collection("productOrderSecrets").doc(o.ref.id), {
          deliveryPin: crypto.randomInt(1000, 10000).toString(),
          buyerId,
          attempts: 0,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }

      // Flash sale units are taken now, paid or not: an unpaid card checkout gives them back (cancelUnpaidOrder).
      for (const [saleId, qty] of saleUnits) {
        t.update(db().collection(FLASH_SALES).doc(saleId), {sold: admin.firestore.FieldValue.increment(qty)});
      }

      if (teamPlan) {
        stageTeamCheckout(t, teamPlan, {
          orderId: orders[0].ref.id, buyerId, buyerFirstName: String(buyerDoc.data()?.firstName || "A buyer").slice(0, 30),
          productId: wanted[0].productId, product: lines[0].product, paid,
        }, teamSettings!, nowMs, placedFields(nowMs, orderSettings));
      }

      if (paid && codeRef) {
        t.update(codeRef, {usedCount: admin.firestore.FieldValue.increment(1)});
      }

      if (paid) {
        for (const l of lines) {
          t.update(l.ref, {
            stock: admin.firestore.FieldValue.increment(-l.item.quantity),
            soldCount: admin.firestore.FieldValue.increment(l.item.quantity),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      }
    });

    logger.log(`🛒 Checkout ${checkoutId} by ${buyerId} via ${paymentMethod}: ${orderIds.length} order(s), ₦${totalAmount}` +
      (creditUsed ? ` + ₦${creditUsed} credit` : ""));
    const plan = teamPlan as TeamPlan | null;
    const groupId = plan?.groupRef.id;
    if (paymentMethod === "wallet" || totalAmount === 0) {
      // Sellers hear about a team order once the team is full (tellTeamComplete), not before.
      await tellCheckoutPaid(buyerId, orderIds, !plan);
      if (plan?.completes && groupId) await tellTeamComplete(groupId);
      return {success: true, checkoutId, orderId: orderIds[0], orderIds, orderNumber: checkoutNumber, totalAmount, creditUsed, groupId};
    }

    // Card: open a Paystack transaction for the whole checkout. If Paystack
    // can't be reached, cancel the orders so nothing waits on a dead payment.
    try {
      const response = await axios.post(
        "https://api.paystack.co/transaction/initialize",
        {
          email: buyerEmail,
          amount: Math.round(totalAmount * 100), // in kobo
          currency: "NGN",
          reference: paymentReference,
          callback_url: resolveCallbackUrl(origin),
          metadata: {userId: buyerId, checkoutId, orderIds, paymentType: "marketplace"},
          channels: ["card", "bank", "ussd", "qr", "mobile_money", "bank_transfer"],
        },
        {headers: {"Authorization": `Bearer ${process.env.PAYSTACK_SECRET_KEY || ""}`, "Content-Type": "application/json"}}
      );
      if (!response.data?.status || !response.data?.data?.authorization_url) {
        throw new Error(response.data?.message || "Paystack did not return a payment link");
      }
      await db().collection("payments").doc(paymentReference).set({
        reference: paymentReference,
        userId: buyerId,
        checkoutId,
        orderIds,
        amount: totalAmount,
        amountKobo: Math.round(totalAmount * 100),
        purpose: "marketplace",
        paymentType: "marketplace",
        access_code: response.data.data.access_code,
        status: "pending",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return {
        success: true,
        checkoutId,
        orderId: orderIds[0],
        orderIds,
        orderNumber: checkoutNumber,
        totalAmount,
        creditUsed,
        groupId,
        authorization_url: response.data.data.authorization_url,
        reference: paymentReference,
      };
    } catch (error: any) {
      logger.error("❌ placeProductOrder Paystack init error:", error.response?.data || error.message);
      await Promise.all(orderIds.map((id) => cancelUnpaidOrder(id, "init_failed").catch(() => undefined)));
      // Unpaid attributions never counted; just close them (update fails, harmlessly, where there is none).
      await Promise.all(orderIds.map((id) => db().collection(PROMO_ATTRIBUTIONS).doc(id).update({
        status: "reversed",
        reversedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }).catch(() => undefined)));
      throw new HttpsError("unavailable", "Could not start card payment. Please try again or pay with your wallet.");
    }
  }
);

/**
 * Checkout preview: the delivery fee and ETA for each seller in the cart, or
 * that they don't deliver to this address. Uses the same pricing as
 * placeProductOrder, which recomputes it. `freeAbove` is checked against the
 * subtotal before any coupon, so it is returned for the app to explain.
 */
export const quoteShipping = onCall(
  {...HOT_OPTIONS, region: "us-central1", cors: true},
  async (request) => {
    await guardMoneyCall(request, "shipping_quote");
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
    const {items, address} = request.data || {};
    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
      throw new HttpsError("invalid-argument", "Your cart must contain between 1 and 50 items");
    }
    const wanted = items.map((i: any) => ({
      productId: String(i?.productId || ""),
      variantId: i?.variantId ? String(i.variantId) : null,
      quantity: Number(i?.quantity) || 1,
    }));
    if (wanted.some((i) => !i.productId || !Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 100)) {
      throw new HttpsError("invalid-argument", "Invalid product or quantity in cart");
    }

    try {
      const ref = await loadShippingReference(db());
      const destination = resolveDestination(ref.regions, address || {});
      const snaps = await db().getAll(...wanted.map((w) => db().collection("products").doc(w.productId)));

      type SellerCart = {providerName: string; subtotal: number; lines: ShippingLine[]};
      const groups = new Map<string, SellerCart>();
      snaps.forEach((snap, idx) => {
        const p = snap.data();
        if (!p) return;
        const w = wanted[idx];
        const variant = w.variantId && Array.isArray(p.variants) ? p.variants.find((v: any) => v.id === w.variantId) : null;
        const g: SellerCart = groups.get(p.providerId) || {providerName: p.providerName || "Verified Provider", subtotal: 0, lines: []};
        // Same price checkout uses: the flash sale price while the product's sale is live.
        const unit = variant ? Number(variant.price) : isSaleLive(p.flashSale, Date.now()) ? Number(p.flashSale.salePrice) : Number(p.price);
        g.subtotal += (unit || 0) * w.quantity;
        g.lines.push(shippingLineOf(p, w.quantity));
        groups.set(p.providerId, g);
      });

      const sellers = await Promise.all(Array.from(groups.entries()).map(async ([providerId, g]) => {
        const profiles = (await profilesQuery(db(), providerId).get()).docs.map(profileFromDoc);
        const quote = quoteSellerShipping({lines: g.lines, profiles, destination, zones: ref.zones, settings: ref.settings, subtotal: g.subtotal});
        return quote.available ?
          {providerId, providerName: g.providerName, available: true, fee: quote.fee, etaMinDays: quote.etaMinDays,
            etaMaxDays: quote.etaMaxDays, freeAbove: quote.freeAbove} :
          {providerId, providerName: g.providerName, available: false, reason: quote.reason};
      }));

      return {
        destination,
        sellers,
        totalShipping: sellers.reduce((sum, s) => sum + (s.available ? s.fee || 0 : 0), 0),
      };
    } catch (err) {
      logger.error("❌ quoteShipping error:", err);
      throw new HttpsError("internal", "Could not work out delivery fees. Please try again.");
    }
  }
);

/**
 * Checkout preview of a promo code: the discount it gives on this cart, worked
 * out the same way placeProductOrder will. This is the only way buyers read
 * codes, so a code's terms (and later its commission) are never exposed.
 */
export const validatePromoCode = onCall(
  {...HOT_OPTIONS, region: "us-central1", cors: true},
  async (request) => {
    await guardMoneyCall(request, "promo_check");
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
    const {code, items} = request.data || {};
    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
      throw new HttpsError("invalid-argument", "Your cart must contain between 1 and 50 items");
    }
    const wanted = items.map((i: any) => ({
      productId: String(i?.productId || ""),
      variantId: i?.variantId ? String(i.variantId) : null,
      quantity: Number(i?.quantity) || 1,
    }));
    if (wanted.some((i) => !i.productId || !Number.isInteger(i.quantity) || i.quantity < 1 || i.quantity > 100)) {
      throw new HttpsError("invalid-argument", "Invalid product or quantity in cart");
    }

    const promo = await loadPromoCode(db(), code, request.auth.uid);
    const snaps = await db().getAll(...wanted.map((w) => db().collection("products").doc(w.productId)));
    const lines = snaps.flatMap((snap, idx) => {
      const p = snap.data();
      if (!p) return [];
      const w = wanted[idx];
      const variant = w.variantId && Array.isArray(p.variants) ? p.variants.find((v: any) => v.id === w.variantId) : null;
      return [{providerId: p.providerId, productId: snap.id, totalPrice: (Number(variant ? variant.price : p.price) || 0) * w.quantity}];
    });
    const discount = allocatePromoDiscount(promo, lines);
    return {
      code: promo.code,
      title: promo.title,
      discountType: promo.discountType,
      discountValue: promo.discountValue,
      discountAmount: discount.total,
      eligibleSubtotal: discount.eligibleSubtotal,
      sellers: Array.from(discount.byProvider.entries()).map(([providerId, amount]) => ({providerId, amount})),
    };
  }
);

/** Already delivered (or further): the buyer keeps or returns it instead of confirming again. */
const PAST_DELIVERY = ["completed", "cancelled", "disputed", "returned", ...RETURN_STATUSES];

/**
 * Buyer confirms they received the items: opens the return window (spec 0009
 * Phase 3), or with returns off releases escrow to the seller.
 */
export const confirmProductOrderReceived = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
    const {orderId} = request.data || {};
    if (!orderId) throw new HttpsError("invalid-argument", "orderId is required");

    const orderRef = db().collection("product_orders").doc(String(orderId));
    const returns = await loadReturnSettings(db());
    let outcome: DeliveryOutcome = {released: false, payout: 0, windowEndsAt: null};
    let before: FirebaseFirestore.DocumentData = {};

    await db().runTransaction(async (t) => {
      const orderSnap = await t.get(orderRef);
      const order = orderSnap.data();
      if (!order) throw new HttpsError("not-found", "Order not found");
      if (order.buyerId !== request.auth!.uid) throw new HttpsError("permission-denied", "This is not your order");
      if (order.paymentStatus !== "escrow_held") {
        throw new HttpsError("failed-precondition", "This order has no payment held in escrow");
      }
      if (PAST_DELIVERY.includes(order.deliveryStatus)) {
        throw new HttpsError("failed-precondition", `This order is already ${String(order.deliveryStatus).replace(/_/g, " ")}`);
      }
      if (order.deliveryStatus === AWAITING_TEAM) throw new HttpsError("failed-precondition", "This team order hasn't gone ahead yet");
      before = order;
      outcome = await stageOrderDelivered(t, orderRef, order, "buyer_confirmed", returns);
    });

    await tellDelivered(before, orderRef.id, outcome, false);
    return {success: true, payoutAmount: outcome.payout, released: outcome.released, returnWindowEndsAt: outcome.windowEndsAt};
  }
);

/**
 * Seller enters the buyer's delivery PIN at handover: releases escrow.
 * Limited to DELIVERY_PIN_MAX_ATTEMPTS wrong guesses per order.
 */
export const verifyProductDeliveryPin = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    await guardMoneyCall(request, "delivery_pin");
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
    const {orderId, pin} = request.data || {};
    if (!orderId || !pin) throw new HttpsError("invalid-argument", "orderId and pin are required");

    const orderRef = db().collection("product_orders").doc(String(orderId));
    const secretRef = db().collection("productOrderSecrets").doc(String(orderId));
    // Widened explicitly: TS can't see the assignments inside the transaction callback.
    let outcome = "wrong_pin" as "released" | "wrong_pin" | "locked";
    let delivered: DeliveryOutcome = {released: false, payout: 0, windowEndsAt: null};
    let before: FirebaseFirestore.DocumentData = {};
    const returns = await loadReturnSettings(db());

    await db().runTransaction(async (t) => {
      const [orderSnap, secretSnap] = await Promise.all([t.get(orderRef), t.get(secretRef)]);
      const order = orderSnap.data();
      const secret = secretSnap.data();
      if (!order) throw new HttpsError("not-found", "Order not found");
      if (order.providerId !== request.auth!.uid) throw new HttpsError("permission-denied", "This is not your order");
      if (order.paymentStatus !== "escrow_held") {
        throw new HttpsError("failed-precondition", "This order has no payment held in escrow");
      }
      if (PAST_DELIVERY.includes(order.deliveryStatus)) {
        throw new HttpsError("failed-precondition", `This order is already ${String(order.deliveryStatus).replace(/_/g, " ")}`);
      }
      if (order.deliveryStatus === AWAITING_TEAM) throw new HttpsError("failed-precondition", "This team order hasn't gone ahead yet");
      // Orders placed before productOrderSecrets existed kept the PIN on the order doc.
      const storedPin = secret?.deliveryPin || order.deliveryPin;
      if (!storedPin) throw new HttpsError("failed-precondition", "No delivery PIN on file for this order");

      const attempts = Number(secret?.attempts) || 0;
      if (attempts >= DELIVERY_PIN_MAX_ATTEMPTS) {
        outcome = "locked";
        return;
      }
      const expected = Buffer.from(String(storedPin));
      const given = Buffer.from(String(pin).trim());
      const matches = expected.length === given.length && crypto.timingSafeEqual(expected, given);
      if (!matches) {
        // Committed (not thrown) so the attempt counter actually persists.
        t.set(secretRef, {attempts: attempts + 1, buyerId: order.buyerId}, {merge: true});
        outcome = attempts + 1 >= DELIVERY_PIN_MAX_ATTEMPTS ? "locked" : "wrong_pin";
        return;
      }

      before = order;
      delivered = await stageOrderDelivered(t, orderRef, order, "delivery_pin_verified", returns);
      t.update(orderRef, {"trackingInfo.deliveredAt": admin.firestore.FieldValue.serverTimestamp()});
      outcome = "released";
    });

    if (outcome === "locked") {
      throw new HttpsError("resource-exhausted", "Too many incorrect PINs. Ask the buyer to confirm receipt in their app, or contact support.");
    }
    if (outcome === "wrong_pin") {
      throw new HttpsError("invalid-argument", "Incorrect Delivery PIN. Please confirm with the buyer or dispatch rider.");
    }
    await tellDelivered(before, orderRef.id, delivered, true);
    return {success: true, payoutAmount: delivered.payout, released: delivered.released, returnWindowEndsAt: delivered.windowEndsAt};
  }
);

/**
 * Admin escrow decision on a product order: release to seller or refund buyer.
 */
export const adminSettleProductOrder = onCall(
  {region: "us-central1", cors: true, secrets: ["EMAIL_PASSWORD", "PAYSTACK_SECRET_KEY"]},
  async (request) => {
    await guardMoneyCall(request, "admin_money");
    const isAdmin = await verifyAdminAuth(request);
    if (!isAdmin) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");
    const {orderId, resolution, notes} = request.data || {};
    if (!orderId || (resolution !== "release" && resolution !== "refund")) {
      throw new HttpsError("invalid-argument", "orderId and resolution ('release' | 'refund') are required");
    }

    const orderRef = db().collection("product_orders").doc(String(orderId));
    let amount = 0;
    let refundTo: "card" | "wallet" = "wallet";
    const teamCheck = (order: FirebaseFirestore.DocumentData) => {
      // Team orders settle themselves: shipped once the team fills, refunded if it doesn't.
      if (order.deliveryStatus === AWAITING_TEAM) {
        throw new HttpsError("failed-precondition", "This team order is waiting for its team; it's refunded automatically if the team doesn't fill");
      }
    };

    if (resolution === "refund") {
      // The one refund path (spec 0009): back the way the buyer paid, with stock, credit, coupon and attribution.
      const r = await refundUndeliveredOrder(orderRef.id, {
        reason: "admin_refund", by: "admin", byUid: request.auth!.uid, note: String(notes || "") || "Refunded by EazyBuka support",
        allowed: [...OPEN_STATUSES, ...RETURN_STATUSES, "disputed", AWAITING_TEAM], strict: true, check: teamCheck,
        extra: {adminNotes: String(notes || ""), adminRefundedAt: admin.firestore.FieldValue.serverTimestamp()},
      });
      if (!r) throw new HttpsError("failed-precondition", "Escrow is not held for this order (status 'awaiting_payment')");
      amount = r.amount;
      refundTo = r.to;
      if (r.to === "card") await startProductCardRefund(db(), orderRef.id).catch((e) => logger.warn(`Card refund for ${orderRef.id} will be retried:`, e));
    } else {
      await db().runTransaction(async (t) => {
        const orderSnap = await t.get(orderRef);
        const order = orderSnap.data();
        if (!order) throw new HttpsError("not-found", "Order not found");
        if (order.paymentStatus !== "escrow_held") {
          throw new HttpsError("failed-precondition", `Escrow is not held for this order (status '${order.paymentStatus}')`);
        }
        teamCheck(order);
        amount = await stageProductEscrowRelease(t, orderRef, order, `admin:${request.auth!.uid}`);
        t.update(orderRef, {adminSettledAt: admin.firestore.FieldValue.serverTimestamp(), adminNotes: String(notes || "")});
      });
    }

    logger.log(`🧾 Admin ${request.auth!.uid} ${resolution}d product order ${orderId}: ₦${amount}`);
    const settled = (await orderRef.get()).data();
    if (settled && resolution === "release") {
      await tellEscrowReleased(settled, orderRef.id, amount);
    } else if (settled) {
      const label = settled.orderNumber || orderRef.id.slice(-6).toUpperCase();
      await sendInAppNotificationAndPush(String(settled.buyerId), {
        title: "💰 Order refunded",
        body: refundTo === "card" ?
          `We're refunding ${naira(amount)} for order #${label} to your card. Your bank may take a few days to show it.` :
          `${naira(amount)} for order #${label} is back in your wallet.`,
        category: "wallet", type: "marketplace_refund", link: "/wallet",
        data: {orderId: orderRef.id, amount: String(amount), type: "marketplace_refund"},
      }).catch((e) => logger.warn("Buyer refund notification error:", e));
      await sendInAppNotificationAndPush(String(settled.providerId), {
        title: "Order refunded by support",
        body: `EazyBuka support refunded order #${label} to the buyer${notes ? `: ${String(notes)}` : ""}.`,
        category: "order", type: "marketplace_order_refunded", link: "/marketplace/orders",
        data: {orderId: orderRef.id, type: "marketplace_order_refunded"},
      }).catch((e) => logger.warn("Seller refund notification error:", e));
      await sendUserEmail(String(settled.buyerId), {
        subject: `Refund for order #${label}`,
        title: "Your order was refunded",
        emoji: "💰",
        paragraphs: [`EazyBuka support refunded order #${label}. ` +
          (refundTo === "card" ? `${naira(amount)} is on its way back to your card.` : `${naira(amount)} is back in your wallet.`),
        ...(notes ? [`Note from support: ${String(notes)}`] : [])],
        details: [["Order", `#${label}`], ["Refund", naira(amount)]],
        cta: {label: "Open your wallet", path: "/wallet", app: "user"},
      });
    }
    return {success: true, resolution, amount};
  }
);

/**
 * Admin refund of an order that was already delivered (escrow released). The
 * buyer gets back everything they paid, into their wallet, and each share of
 * the release is taken back from wherever it now is:
 *   seller payout and promoter commission → from their 48-hour hold if it
 *     hasn't ended (the hold is cancelled), otherwise from their wallet;
 *   platform fee → from commission revenue; EazyBuka's own top-up for a
 *     platform code → back to marketing expense.
 * If a wallet no longer holds its share (already withdrawn), nothing moves
 * and the admin is told to settle the rest with a ledger adjustment.
 */
export const adminRefundDeliveredProductOrder = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    await guardMoneyCall(request, "admin_money");
    if (!(await verifyAdminAuth(request))) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");
    const adminId = request.auth!.uid;
    const orderId = String(request.data?.orderId || "");
    const reason = String(request.data?.reason || "").trim().slice(0, 300);
    if (!orderId) throw new HttpsError("invalid-argument", "orderId is required");
    if (!reason) throw new HttpsError("invalid-argument", "Give a reason; the buyer, seller and promoter see it");

    const orderRef = db().collection("product_orders").doc(orderId);
    let refunded = 0;
    await db().runTransaction(async (t) => {
      // ---- reads ----
      const order = (await t.get(orderRef)).data();
      if (!order) throw new HttpsError("not-found", "Order not found");
      if (order.paymentStatus !== "escrow_released" || !order.settlementJournalId) {
        throw new HttpsError("failed-precondition", `Only delivered orders can be refunded here (this one is '${order.paymentStatus}')`);
      }
      const journalId = String(order.settlementJournalId);
      const promoterId = hasPromoter(order) ? String(order.promoterId) : null;
      const totalKobo = toKobo(order.totalAmount);
      const payoutKobo = toKobo(order.payoutAmount);
      const commissionKobo = promoterId ? toKobo(order.commissionPaidOut) : 0;
      const feeKobo = toKobo(order.platformFee);
      const topUpKobo = order.discountFundedBy === "platform" ? toKobo(order.discountAmount) : 0;
      const creditKobo = toKobo(order.creditAmount);
      if (payoutKobo + commissionKobo + feeKobo !== totalKobo + topUpKobo + creditKobo) {
        throw new HttpsError("failed-precondition", "This order's settlement doesn't add up; refund it with a ledger adjustment instead");
      }

      const [sellerHold, promoterHold] = await Promise.all([
        t.get(db().collection(EARNING_HOLDS).doc(journalId)),
        promoterId ? t.get(db().collection(EARNING_HOLDS).doc(`${journalId}:promoter`)) : Promise.resolve(null),
      ]);
      const sellerHeld = sellerHold.data()?.status === "held";
      const promoterHeld = promoterHold?.data()?.status === "held";
      const sellerAccount = sellerHeld ? providerPendingAccount(order.providerId) : userWalletAccount(order.providerId);
      const promoterAccount = promoterId ? (promoterHeld ? promoterPendingAccount(promoterId) : userWalletAccount(promoterId)) : null;

      // Check the money is still there, to say so plainly instead of the ledger refusing.
      const balances = await Promise.all([sellerAccount, ...(promoterAccount ? [promoterAccount] : [])]
        .map((id) => t.get(db().collection(LEDGER_COLLECTIONS.accounts).doc(id))));
      const short = [
        {who: "seller", held: sellerHeld, need: payoutKobo, have: Number(balances[0].data()?.balanceKobo) || 0},
        ...(promoterAccount ? [{who: "promoter", held: promoterHeld, need: commissionKobo, have: Number(balances[1].data()?.balanceKobo) || 0}] : []),
      ].find((b) => b.need > b.have);
      if (short) {
        const where = short.held ? "held earnings" : "wallet";
        throw new HttpsError("failed-precondition",
          `The ${short.who}'s ${where} has only ₦${(short.have / 100).toLocaleString("en-NG")} ` +
          `of the ₦${(short.need / 100).toLocaleString("en-NG")} to take back. ` +
          "Nothing was refunded; settle this order with a ledger adjustment.");
      }

      // ---- money ----
      const refundJournalId = `product_order:${orderId}:refund_after_delivery`;
      const builder = new EntryBuilder();
      if (payoutKobo > 0) builder.debit(sellerAccount, payoutKobo);
      if (commissionKobo > 0 && promoterAccount) builder.debit(promoterAccount, commissionKobo);
      if (feeKobo > 0) builder.debit(PLATFORM_ACCOUNTS.commissionRevenue.accountId, feeKobo);
      if (topUpKobo > 0) builder.credit(PLATFORM_ACCOUNTS.marketingExpense.accountId, topUpKobo);
      // Credit the buyer spent goes back to their credit, which EazyBuka owes again.
      if (creditKobo > 0) builder.credit(PLATFORM_ACCOUNTS.customerCredit.accountId, creditKobo);
      if (totalKobo > 0) builder.credit(userWalletAccount(order.buyerId), totalKobo);
      const label = order.orderNumber || orderId.slice(-6).toUpperCase();
      const takeBack = (uid: string, kobo: number, held: boolean, title: string): WalletLeg => ({
        uid,
        ...(held ? {} : {balanceDelta: -kobo / 100}),
        counters: {...(held ? {heldEarnings: -kobo / 100} : {}), totalEarnings: -kobo / 100},
        record: {type: "marketplace_refund_clawback", title, description: reason, orderId, amount: kobo / 100, direction: "debit"},
      });
      const wallets: WalletLeg[] = [{
        uid: order.buyerId,
        balanceDelta: totalKobo / 100,
        counters: {totalRefunded: totalKobo / 100},
        record: {type: "marketplace_refund", title: `Refund: Marketplace Order #${label}`, description: reason, orderId},
      }];
      if (payoutKobo > 0) wallets.push(takeBack(order.providerId, payoutKobo, sellerHeld, `Refund taken back: Order #${label}`));
      if (commissionKobo > 0 && promoterId) wallets.push(takeBack(promoterId, commissionKobo, promoterHeld, `Commission taken back: Order #${label}`));

      await moveMoney(db(), t, {
        journalId: refundJournalId,
        type: "marketplace_refund_after_delivery",
        description: `Delivered marketplace order ${label} refunded`,
        entries: builder.entries,
        actor: {type: "admin", id: adminId},
        reason,
        refs: {orderId},
        wallets,
      });

      // ---- writes ----
      if (sellerHeld) t.update(sellerHold.ref, {status: "reversed", reversedAt: admin.firestore.FieldValue.serverTimestamp()});
      if (promoterHeld && promoterHold) t.update(promoterHold.ref, {status: "reversed", reversedAt: admin.firestore.FieldValue.serverTimestamp()});
      stageAttributionClawedBack(t, orderId, order, commissionKobo / 100, !promoterHeld, refundJournalId);
      stageCreditRestore(db(), t, String(order.buyerId), creditKobo / 100, orderId, `Order #${label} was refunded`);
      t.update(orderRef, {
        paymentStatus: "refunded",
        refundedAfterDelivery: true,
        refundAmount: totalKobo / 100,
        refundJournalId,
        adminNotes: reason,
        adminRefundedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      refunded = totalKobo / 100;
    });

    logger.log(`🧾 Admin ${adminId} refunded delivered product order ${orderId}: ₦${refunded}`);
    return {success: true, amount: refunded};
  }
);

/**
 * Cancel a card-checkout order that was never paid: reverse its promoter
 * attribution and give back any EazyBuka credit it held. Does nothing once the
 * order is no longer awaiting payment, so it is safe to run twice.
 * @param {string} orderId The product order.
 * @param {string} reason Why: "init_failed" or Paystack's status.
 * @param {FirebaseFirestore.Firestore} firestore Firestore.
 */
export async function cancelUnpaidOrder(orderId: string, reason: string, firestore: FirebaseFirestore.Firestore = db()): Promise<void> {
  const ref = firestore.collection("product_orders").doc(orderId);
  await firestore.runTransaction(async (t) => {
    const order = (await t.get(ref)).data();
    if (!order || order.paymentStatus !== "awaiting_payment") return;
    stageAttributionReversed(t, orderId, order, false);
    releaseFlashSaleUnits(firestore, t, order);
    if (order.groupBuyId) stageTeamPlaceReleased(t, String(order.groupBuyId), String(order.buyerId));
    stageCreditRestore(firestore, t, String(order.buyerId), Number(order.creditAmount) || 0, orderId,
      `Order #${order.orderNumber || orderId.slice(-6).toUpperCase()} wasn't paid`);
    t.update(ref, {
      paymentStatus: "payment_failed",
      deliveryStatus: "cancelled",
      paymentFailureReason: reason,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
}

/** A team refund: how much, and whether it goes back to the card or the wallet. */
export interface TeamRefund {
  amount: number;
  to: "card" | "wallet";
}

/**
 * Refund a paid team order whose team didn't fill (expireTeamBuys), through the
 * one refund path (refundUndeliveredOrder): back the way it was paid, credit and
 * stock back. Only an order still waiting for its team is refunded, so a retry does nothing.
 * @param {string} orderId The product order.
 * @return {Promise<TeamRefund | null>} What was refunded (amount 0 if already settled), or null if never paid.
 */
export async function refundTeamOrder(orderId: string): Promise<TeamRefund | null> {
  const r = await refundUndeliveredOrder(orderId, {
    reason: "team_not_filled", by: "system", allowed: [AWAITING_TEAM], journalSuffix: "team_refund",
    note: "Your team didn't fill in time, so your payment was refunded", extra: {refundReason: "team_not_filled"},
  });
  return r ? {amount: r.amount, to: r.to} : null;
}

/**
 * Fulfil a marketplace card checkout: move every seller order in it from
 * awaiting_payment to escrow_held, take the items out of stock, and hold the
 * money in escrow on the ledger. Escrow is released per order on delivery
 * (confirmProductOrderReceived / verifyProductDeliveryPin), as for wallet pay.
 * @param {FirebaseFirestore.Transaction} t The fulfilment transaction.
 * @param {HandlerContext} ctx The payment, the Paystack charge and who is fulfilling it.
 * @return {Promise<HandlerOutcome>} The orders paid for.
 */
const fulfillMarketplacePayment: PurposeHandler = async (t, {db, reference, payment, transaction, source}) => {
  const buyerId = String(payment.userId || "");
  const orderIds: string[] = Array.isArray(payment.orderIds) ? payment.orderIds.map(String) : [];
  if (!buyerId || orderIds.length === 0) throw new PaymentFlaggedError("Marketplace payment is missing its buyer or orders");

  const orderRefs = orderIds.map((id) => db.collection("product_orders").doc(id));
  // Not a transaction read: the admin's timings (cached).
  const orderSettings = await loadOrderSettings(db);

  // ---- reads ----
  const orderSnaps = await Promise.all(orderRefs.map((r) => t.get(r)));
  const orders = orderSnaps.map((snap, i) => {
    const order = snap.data();
    if (!order) throw new PaymentFlaggedError(`Order ${orderIds[i]} no longer exists; this charge needs a refund`);
    if (order.buyerId !== buyerId) throw new PaymentFlaggedError(`Order ${orderIds[i]} belongs to another buyer`);
    if (order.paymentStatus !== "awaiting_payment") {
      throw new PaymentFlaggedError(`Order ${orderIds[i]} is '${order.paymentStatus}', not awaiting payment; this charge needs a refund`);
    }
    return order;
  });

  const wantedByProduct = new Map<string, number>();
  for (const order of orders) {
    for (const item of order.items || []) {
      wantedByProduct.set(item.productId, (wantedByProduct.get(item.productId) || 0) + (Number(item.quantity) || 0));
    }
  }
  const productIds = [...wantedByProduct.keys()];
  const productSnaps = await Promise.all(productIds.map((id) => t.get(db.collection("products").doc(id))));
  // One use of the checkout's code, if it has a promo_codes document.
  const usedCode = orders.map((o) => o.couponCode).find(Boolean);
  const usedCodeSnap = usedCode ? await t.get(db.collection(PROMO_CODES).doc(String(usedCode))) : null;
  // A team member paying by card: the team must still be forming (else this charge is refunded).
  const teamOrder = orders.find((o) => o.groupBuyId);
  const teamPay = teamOrder ? await planTeamPayment(db, t, String(teamOrder.groupBuyId), buyerId) : null;
  if (teamPay && "closed" in teamPay) {
    throw new PaymentFlaggedError(`Team ${teamOrder?.groupBuyId} closed before this member paid; this charge needs a refund`);
  }
  productSnaps.forEach((snap, i) => {
    const stock = Number(snap.data()?.stock);
    if (!snap.exists) throw new PaymentFlaggedError(`Product ${productIds[i]} no longer exists; this charge needs a refund`);
    if (!Number.isNaN(stock) && stock < (wantedByProduct.get(productIds[i]) || 0)) {
      throw new PaymentFlaggedError(`"${snap.data()?.title || productIds[i]}" sold out while this buyer was paying; this charge needs a refund`);
    }
  });

  await postJournal(db, t, {
    journalId: `paystack:charge:${reference}`,
    type: "marketplace_payment",
    description: `Card payment for marketplace checkout ${payment.checkoutId || reference}`,
    entries: chargeLedgerEntries(transaction, PLATFORM_ACCOUNTS.escrow.accountId),
    actor: {type: "system", id: `paystack:${source}`},
    refs: {paystackReference: reference, checkoutId: String(payment.checkoutId || ""), userId: buyerId},
  });

  // ---- writes ----
  orders.forEach((order, i) => stageAttributionPaid(t, orderIds[i], order));
  if (usedCodeSnap?.exists) t.update(usedCodeSnap.ref, {usedCount: admin.firestore.FieldValue.increment(1)});
  const teamFills = !!teamPay && !("closed" in teamPay) && teamPay.completes;
  // Paid: the seller's clock starts now, unless the order still waits for its team.
  const placed = placedFields(Date.now(), orderSettings);
  orderRefs.forEach((ref, i) => {
    t.update(ref, {
      paymentStatus: "escrow_held",
      paidAt: admin.firestore.FieldValue.serverTimestamp(),
      ledgerJournalId: `paystack:charge:${reference}`,
      ...(teamFills ? {deliveryStatus: "order_placed", teamCompletedAt: admin.firestore.FieldValue.serverTimestamp()} : {}),
      ...(!orders[i].groupBuyId || teamFills ? placed : {}),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
  if (teamOrder && teamPay && !("closed" in teamPay)) {
    stageTeamPayment(t, String(teamOrder.groupBuyId), buyerId, teamPay.completes,
      teamPay.otherOrderIds.filter((id) => !orderIds.includes(id)), placed);
  }
  productSnaps.forEach((snap, i) => {
    const quantity = wantedByProduct.get(productIds[i]) || 0;
    t.update(snap.ref, {
      stock: admin.firestore.FieldValue.increment(-quantity),
      soldCount: admin.firestore.FieldValue.increment(quantity),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });

  return {
    result: {orderIds, orderId: orderIds[0], checkoutId: payment.checkoutId || null},
    afterCommit: async () => {
      logger.log(`✅ Marketplace checkout ${payment.checkoutId} paid by card: ${orderIds.length} order(s)`);
      await tellCheckoutPaid(buyerId, orderIds, !teamOrder);
      if (teamFills && teamOrder) await tellTeamComplete(String(teamOrder.groupBuyId));
    },
  };
};

registerPurposeHandler("marketplace", fulfillMarketplacePayment, {
  // Abandoned or failed card payment: cancel the orders that were waiting for it.
  onNotPaid: async (db, _reference, payment, paystackStatus) => {
    const orderIds: string[] = Array.isArray(payment.orderIds) ? payment.orderIds.map(String) : [];
    for (const id of orderIds) await cancelUnpaidOrder(id, paystackStatus, db);
  },
});

/**
 * Browser fallback after Paystack redirects back from a marketplace card
 * checkout. The signed webhook normally marks the orders paid first.
 */
export const verifyMarketplacePayment = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"], cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
    const {reference} = request.data || {};
    if (!reference) throw new HttpsError("invalid-argument", "Payment reference is required");

    const paymentSnap = await db().collection("payments").doc(String(reference)).get();
    const paymentRecord = paymentSnap.data();
    if (!paymentRecord || purposeOf(paymentRecord) !== "marketplace") {
      throw new HttpsError("invalid-argument", "This reference is not a marketplace payment");
    }
    if (paymentRecord.userId !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Unauthorized: this payment belongs to another user");
    }

    const outcome = await fulfillPayment(db(), String(reference), "callback");
    if (outcome.status === "fulfilled" || outcome.status === "already_fulfilled") {
      const {orderIds, orderId} = outcome.result as {orderIds: string[]; orderId: string};
      return {success: true, message: "Payment confirmed. Your order is secured in escrow.", orderIds, orderId};
    }
    if (outcome.status === "flagged") {
      throw new HttpsError("failed-precondition",
        "We received your payment but couldn't confirm the order automatically. Our team has been alerted and will contact you.");
    }
    throw new HttpsError("failed-precondition", "Payment was not completed. Your order has not been charged.");
  }
);
