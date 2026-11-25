// =============================================================================
// ORDER LIFECYCLE RULES (spec 0009, Phase 2 item 9): the admin's timings and
// the deadline maths. Pure apart from loading the settings, so it is unit tested
// on its own (test/order-rules.test.ts).
//
// Every state an order can wait in has an owner and a deadline:
//   order_placed       seller accepts or declines by acceptBy (reminders 12h and 2h before)
//   confirmed          seller ships by shipBy (from their handling days); late by
//                      lateShipGraceDays more → cancelled. Buyer may cancel from shipBy on.
//   dispatched         arrives by deliverBy (shipping ETA + grace); then "Not received?"
//   delivery_claimed   buyer confirms or disputes by autoCompleteAt, else it completes
//   ready_for_pickup   buyer collects by pickupBy (reminders on day 3 and day 6), then admin
//
// Reminders and soft deadlines share one timer per order (reminderAt + reminderKind):
// an order waits in one state at a time, and every transition replaces it.
// =============================================================================

import * as admin from "firebase-admin";
import {cached} from "../shared/cache.js";

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

export const DEFAULT_ORDER_SETTINGS = {
  /** Hours a seller has to accept a paid order. */
  acceptHours: 24,
  /** Days to ship after accepting, when the seller hasn't set their own. */
  defaultHandlingDays: 2,
  /** The most handling days a seller may set. */
  maxHandlingDays: 5,
  /** Days after shipBy before a late order is cancelled. */
  lateShipGraceDays: 2,
  /** Days after the shipping ETA before the buyer can say it never came. */
  deliveryGraceDays: 2,
  /** The ETA used when an order has no shipping quote (legacy flat fees). */
  fallbackEtaDays: 5,
  /** Hours after a delivery claim before the order completes on its own. */
  autoCompleteHours: 72,
  /** Days a buyer has to collect a pickup order. */
  pickupDays: 7,
  /** Hours a seller has to answer a buyer's cancellation request (silence approves). */
  cancelResponseHours: 24,
  /** Failed delivery attempts before the order is cancelled. */
  maxFailedAttempts: 2,
  /** Seller performance: below these (over the last 90 days) an admin is alerted. */
  minAcceptanceRate: 80,
  minOnTimeRate: 80,
  maxCancellationRate: 10,
  /** A seller needs this many orders in the window before alerts apply. */
  minOrdersForAlert: 5,
};
export type OrderSettings = typeof DEFAULT_ORDER_SETTINGS;

const LIMITS: Record<keyof OrderSettings, [number, number]> = {
  acceptHours: [1, 168],
  defaultHandlingDays: [0, 30],
  maxHandlingDays: [1, 30],
  lateShipGraceDays: [0, 14],
  deliveryGraceDays: [0, 14],
  fallbackEtaDays: [1, 30],
  autoCompleteHours: [24, 336],
  pickupDays: [1, 30],
  cancelResponseHours: [1, 168],
  maxFailedAttempts: [1, 5],
  minAcceptanceRate: [0, 100],
  minOnTimeRate: [0, 100],
  maxCancellationRate: [0, 100],
  minOrdersForAlert: [1, 1000],
};

/**
 * The admin's settings over the defaults; anything missing or out of range falls back.
 * @param {Record<string, unknown>} raw platform_settings/orders.
 * @return {OrderSettings} Usable settings.
 */
export function parseOrderSettings(raw: Record<string, unknown>): OrderSettings {
  const out = {...DEFAULT_ORDER_SETTINGS};
  for (const key of Object.keys(LIMITS) as Array<keyof OrderSettings>) {
    const n = raw[key];
    const [min, max] = LIMITS[key];
    if (typeof n === "number" && Number.isInteger(n) && n >= min && n <= max) out[key] = n;
  }
  if (out.defaultHandlingDays > out.maxHandlingDays) out.defaultHandlingDays = out.maxHandlingDays;
  return out;
}

/**
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @return {Promise<OrderSettings>} platform_settings/orders, cached for a minute.
 */
export async function loadOrderSettings(db: FirebaseFirestore.Firestore = admin.firestore()): Promise<OrderSettings> {
  const raw = await cached("platform_settings/orders", 60_000,
    async () => (await db.collection("platform_settings").doc("orders").get()).data() || {});
  return parseOrderSettings(raw);
}

/**
 * A seller's handling days, within the admin's limit.
 * @param {unknown} sellerValue What the seller set (users/{uid}.handlingDays), if anything.
 * @param {OrderSettings} s The settings.
 * @return {number} Whole days.
 */
export function handlingDaysFor(sellerValue: unknown, s: OrderSettings): number {
  const n = Number(sellerValue);
  if (sellerValue === undefined || sellerValue === null || !Number.isInteger(n) || n < 0) return s.defaultHandlingDays;
  return Math.min(n, s.maxHandlingDays);
}

export type ReminderKind =
  | "accept_12h" | "accept_2h" // seller: accept soon
  | "late_ship" // buyer: past shipBy, may cancel; seller: you're late
  | "not_received" // buyer: past deliverBy without a delivery claim
  | "auto_complete_24h" // buyer: the order completes in a day
  | "pickup_d3" | "pickup_d6" // buyer: collect your order
  | "pickup_expired" // admin: not collected in time
  | "return_window_1d"; // buyer: the return window closes in a day (spec 0009 returns)

/** A deadline-and-timer patch, in milliseconds; the caller turns it into Timestamps. */
export interface DeadlinePatch {
  [field: string]: number | string | null;
}

/**
 * @param {number} at When the timer fires.
 * @param {ReminderKind | null} kind What it does, or null for no timer.
 * @return {DeadlinePatch} reminderAt and reminderKind.
 */
function timer(at: number | null, kind: ReminderKind | null): DeadlinePatch {
  return {reminderAt: kind ? at : null, reminderKind: kind};
}

/**
 * Turn a patch's times into Timestamps, ready to write.
 * @param {DeadlinePatch} patch From one of the *Deadlines functions.
 * @return {Record<string, unknown>} Firestore fields.
 */
export function asFields(patch: DeadlinePatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    out[k] = typeof v === "number" && k !== "handlingDays" ? admin.firestore.Timestamp.fromMillis(v) : v;
  }
  return out;
}

/**
 * The fields an order gets when it starts waiting for the seller.
 * @param {number} nowMs When the clock starts (paid, or the team filled).
 * @param {OrderSettings} s The settings.
 * @return {Record<string, unknown>} acceptBy, the reminder, placedAt and a history entry.
 */
export function placedFields(nowMs: number, s: OrderSettings): Record<string, unknown> {
  return {
    ...asFields(placedDeadlines(nowMs, s)),
    placedAt: admin.firestore.Timestamp.fromMillis(nowMs),
    history: admin.firestore.FieldValue.arrayUnion({status: "order_placed", by: "system", note: "Paid; waiting for the seller to accept", at: admin.firestore.Timestamp.fromMillis(nowMs)}),
  };
}

/**
 * Paid and waiting for the seller (or the team just filled).
 * @param {number} nowMs When the clock starts.
 * @param {OrderSettings} s The settings.
 * @return {DeadlinePatch} acceptBy and its first reminder.
 */
export function placedDeadlines(nowMs: number, s: OrderSettings): DeadlinePatch {
  const acceptBy = nowMs + s.acceptHours * HOUR;
  // The first reminder that's still ahead: 12h left, else 2h left, else none.
  const first = s.acceptHours > 12 ? {at: acceptBy - 12 * HOUR, kind: "accept_12h" as const} :
    s.acceptHours > 2 ? {at: acceptBy - 2 * HOUR, kind: "accept_2h" as const} : null;
  return {acceptBy, ...timer(first?.at ?? null, first?.kind ?? null)};
}

/**
 * The seller accepted.
 * @param {number} nowMs Now.
 * @param {number} handlingDays The seller's handling days.
 * @return {DeadlinePatch} shipBy, with the late-ship timer at shipBy.
 */
export function acceptedDeadlines(nowMs: number, handlingDays: number): DeadlinePatch {
  // At least a day, even for a seller who says 0: same-day sellers still get the evening.
  const shipBy = nowMs + Math.max(1, handlingDays) * DAY;
  return {shipBy, handlingDays, ...timer(shipBy, "late_ship")};
}

/**
 * @param {number} shipByMs The order's shipBy.
 * @param {OrderSettings} s The settings.
 * @return {number} When a late order is cancelled.
 */
export function lateCancelAt(shipByMs: number, s: OrderSettings): number {
  return shipByMs + s.lateShipGraceDays * DAY;
}

/**
 * Handed to the courier.
 * @param {number} nowMs Now.
 * @param {number | null | undefined} etaMaxDays The shipping quote's longest ETA.
 * @param {OrderSettings} s The settings.
 * @return {DeadlinePatch} deliverBy, with the "not received" timer there.
 */
export function dispatchedDeadlines(nowMs: number, etaMaxDays: number | null | undefined, s: OrderSettings): DeadlinePatch {
  const eta = typeof etaMaxDays === "number" && etaMaxDays > 0 ? etaMaxDays : s.fallbackEtaDays;
  const deliverBy = nowMs + (eta + s.deliveryGraceDays) * DAY;
  return {deliverBy, ...timer(deliverBy, "not_received")};
}

/**
 * The seller or rider says it was delivered.
 * @param {number} nowMs Now.
 * @param {OrderSettings} s The settings.
 * @return {DeadlinePatch} autoCompleteAt, with a reminder a day before.
 */
export function claimedDeadlines(nowMs: number, s: OrderSettings): DeadlinePatch {
  const autoCompleteAt = nowMs + s.autoCompleteHours * HOUR;
  return {autoCompleteAt, ...timer(autoCompleteAt - DAY, "auto_complete_24h")};
}

/**
 * A pickup order is ready to collect.
 * @param {number} nowMs Now.
 * @param {OrderSettings} s The settings.
 * @return {DeadlinePatch} pickupBy, with the first collection reminder.
 */
export function pickupDeadlines(nowMs: number, s: OrderSettings): DeadlinePatch {
  const pickupBy = nowMs + s.pickupDays * DAY;
  const first = nextPickupTimer(nowMs, pickupBy, null);
  return {pickupBy, ...timer(first?.at ?? null, first?.kind ?? null)};
}

/**
 * @param {number} readyMs When it became ready.
 * @param {number} pickupByMs Its pickupBy.
 * @param {ReminderKind | null} after The reminder just sent (null for the first).
 * @return {{at: number, kind: ReminderKind} | null} The next pickup timer.
 */
function nextPickupTimer(readyMs: number, pickupByMs: number, after: ReminderKind | null): {at: number; kind: ReminderKind} | null {
  const all: Array<{at: number; kind: ReminderKind}> = [
    {at: readyMs + 3 * DAY, kind: "pickup_d3"},
    {at: readyMs + 6 * DAY, kind: "pickup_d6"},
    {at: pickupByMs, kind: "pickup_expired"},
  ];
  const steps = all.filter((step) => step.kind === "pickup_expired" || step.at < pickupByMs);
  const from = after ? steps.findIndex((step) => step.kind === after) + 1 : 0;
  return steps[from] || null;
}

/**
 * The timer after one has fired.
 * @param {ReminderKind} fired The reminder just handled.
 * @param {object} order The order's deadlines, in ms (acceptBy, pickupBy, readyAt).
 * @return {DeadlinePatch} The next reminderAt/reminderKind (both null when none).
 */
export function nextTimer(fired: ReminderKind, order: {acceptBy?: number; pickupBy?: number; readyAt?: number}): DeadlinePatch {
  if (fired === "accept_12h" && order.acceptBy) return timer(order.acceptBy - 2 * HOUR, "accept_2h");
  if ((fired === "pickup_d3" || fired === "pickup_d6") && order.pickupBy && order.readyAt) {
    const next = nextPickupTimer(order.readyAt, order.pickupBy, fired);
    if (next) return timer(next.at, next.kind);
  }
  return timer(null, null);
}

/** Which state each timer belongs to: a timer found on an order in any other state is stale. */
export const TIMER_STATUS: Record<ReminderKind, string> = {
  accept_12h: "order_placed",
  accept_2h: "order_placed",
  late_ship: "confirmed",
  not_received: "dispatched",
  auto_complete_24h: "delivery_claimed",
  pickup_d3: "ready_for_pickup",
  pickup_d6: "ready_for_pickup",
  pickup_expired: "ready_for_pickup",
  return_window_1d: "delivered",
};

/** States in which an order is still on its way (paid, not finished). */
export const OPEN_STATUSES = ["order_placed", "confirmed", "processing", "dispatched", "delivery_claimed", "ready_for_pickup"];

/** Seller decline reasons. */
export const DECLINE_REASONS = {
  out_of_stock: "Out of stock",
  cannot_deliver: "Can't deliver to this address",
  price_error: "Price error",
} as const;
export type DeclineReason = keyof typeof DECLINE_REASONS;

/** Buyer cancellation reasons. */
export const BUYER_CANCEL_REASONS = {
  changed_mind: "Changed my mind",
  found_cheaper: "Found it cheaper elsewhere",
  ordered_by_mistake: "Ordered by mistake",
  too_slow: "It's taking too long",
  other: "Other",
} as const;

/**
 * What the buyer may do about cancelling right now.
 * @param {string} status The order's deliveryStatus.
 * @param {number | null} shipByMs Its shipBy, if accepted.
 * @param {boolean} requestPending A cancellation request is already waiting.
 * @param {number} nowMs Now.
 * @return {"instant" | "request" | "pending" | "none"} Instant cancel, ask the seller, already asked, or not allowed.
 */
export function buyerCancelMode(status: string, shipByMs: number | null, requestPending: boolean, nowMs: number): "instant" | "request" | "pending" | "none" {
  if (status === "order_placed") return "instant";
  if (status === "confirmed" || status === "processing") {
    if (shipByMs && nowMs >= shipByMs) return "instant";
    return requestPending ? "pending" : "request";
  }
  return "none";
}

/**
 * Seller performance over a window of orders.
 * @param {object[]} orders The seller's orders (fields in ms; null when not reached).
 * @return {object} Rates in whole percent (null with nothing to measure) and the usual handling days.
 */
export function sellerPerformance(orders: Array<{
  placedAt: number | null; acceptedAt: number | null; declined: boolean; missed: "accept" | "ship" | null;
  dispatchedAt: number | null; shipBy: number | null; sellerCancelled: boolean;
}>): {
  orders: number; acceptanceRate: number | null; avgAcceptHours: number | null; onTimeRate: number | null;
  cancellationRate: number | null; usualShipDays: number | null;
} {
  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : null);
  const placed = orders.filter((o) => o.placedAt !== null);
  const accepted = placed.filter((o) => o.acceptedAt !== null);
  const decided = placed.filter((o) => o.acceptedAt !== null || o.declined || o.missed === "accept");
  const acceptHours = accepted.map((o) => ((o.acceptedAt as number) - (o.placedAt as number)) / HOUR);
  const shipped = placed.filter((o) => o.dispatchedAt !== null && o.shipBy !== null);
  const onTime = shipped.filter((o) => (o.dispatchedAt as number) <= (o.shipBy as number));
  const shipDays = placed.filter((o) => o.dispatchedAt !== null)
    .map((o) => ((o.dispatchedAt as number) - (o.placedAt as number)) / DAY)
    .sort((a, b) => a - b);
  const median = shipDays.length ? shipDays[Math.floor((shipDays.length - 1) / 2)] : null;
  return {
    orders: placed.length,
    acceptanceRate: pct(accepted.length, decided.length),
    avgAcceptHours: acceptHours.length ? Math.round((acceptHours.reduce((a, b) => a + b, 0) / acceptHours.length) * 10) / 10 : null,
    onTimeRate: pct(onTime.length, shipped.length),
    cancellationRate: pct(placed.filter((o) => o.sellerCancelled).length, placed.length),
    usualShipDays: median === null ? null : Math.max(1, Math.ceil(median)),
  };
}

/**
 * Which thresholds a seller misses (only once they have enough orders).
 * @param {object} p Their performance (sellerPerformance).
 * @param {OrderSettings} s The settings.
 * @return {string[]} Plain descriptions; empty when they're fine.
 */
export function sellerShortfalls(p: ReturnType<typeof sellerPerformance>, s: OrderSettings): string[] {
  if (p.orders < s.minOrdersForAlert) return [];
  const out: string[] = [];
  if (p.acceptanceRate !== null && p.acceptanceRate < s.minAcceptanceRate) out.push(`accepts ${p.acceptanceRate}% of orders (minimum ${s.minAcceptanceRate}%)`);
  if (p.onTimeRate !== null && p.onTimeRate < s.minOnTimeRate) out.push(`ships ${p.onTimeRate}% on time (minimum ${s.minOnTimeRate}%)`);
  if (p.cancellationRate !== null && p.cancellationRate > s.maxCancellationRate) {
    out.push(`cancels ${p.cancellationRate}% of orders (maximum ${s.maxCancellationRate}%)`);
  }
  return out;
}
