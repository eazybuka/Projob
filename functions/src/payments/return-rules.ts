// =============================================================================
// RETURNS WINDOW RULES (spec 0009, Phase 3 item 11): the admin's settings and
// the deadline maths. Pure apart from loading the settings, so it is unit tested
// on its own (test/return-rules.test.ts).
//
// A delivered order waits in "delivered" with the seller's money still in escrow
// until returnWindowEndsAt (decided 2026-11-24: hold it, so a refund never has to
// be taken back from a seller). Then, if the buyer asks to return it:
//   return_requested   seller accepts or refuses (→ support) by returnRespondBy; silence accepts
//   return_accepted    buyer sends it back by returnSendBy, or the return lapses and the seller is paid
//   return_shipped     seller confirms it arrived (→ refund) or reports a problem (→ support)
//                      by returnReceiveBy; silence refunds
//   returned           refunded: faults in full, change of mind without the delivery fee
// =============================================================================

import * as admin from "firebase-admin";
import {cached} from "../shared/cache.js";
import {DAY, HOUR} from "./order-rules.js";

export type ReturnShipping = "buyer" | "seller" | "seller_if_fault";

export const DEFAULT_RETURN_SETTINGS = {
  /** Days after delivery a buyer may ask to return; 0 turns returns off (delivery pays the seller at once). */
  windowDays: 7,
  /** Hours a seller has to answer a return request (silence accepts). */
  respondHours: 48,
  /** Days the buyer has to send an accepted return back. */
  sendBackDays: 7,
  /** Days the seller has, once it's sent, to confirm it arrived (silence refunds). */
  receiveDays: 7,
  /** Whether a buyer may return an item because they changed their mind. */
  changeOfMindAllowed: true,
  /** Who arranges and pays the postage back. Nothing moves through EazyBuka for it. */
  returnShipping: "seller_if_fault" as ReturnShipping,
  /** Categories whose items can't be returned for a change of mind (food, opened consumables). */
  nonReturnableCategoryIds: [] as string[],
};
export type ReturnSettings = typeof DEFAULT_RETURN_SETTINGS;

const LIMITS: Record<"windowDays" | "respondHours" | "sendBackDays" | "receiveDays", [number, number]> = {
  windowDays: [0, 30],
  respondHours: [1, 168],
  sendBackDays: [1, 30],
  receiveDays: [1, 30],
};

/**
 * The admin's settings over the defaults; anything missing or out of range falls back.
 * @param {Record<string, unknown>} raw platform_settings/returns.
 * @return {ReturnSettings} Usable settings.
 */
export function parseReturnSettings(raw: Record<string, unknown>): ReturnSettings {
  const out: ReturnSettings = {...DEFAULT_RETURN_SETTINGS, nonReturnableCategoryIds: []};
  for (const key of Object.keys(LIMITS) as Array<keyof typeof LIMITS>) {
    const n = raw[key];
    const [min, max] = LIMITS[key];
    if (typeof n === "number" && Number.isInteger(n) && n >= min && n <= max) out[key] = n;
  }
  if (typeof raw.changeOfMindAllowed === "boolean") out.changeOfMindAllowed = raw.changeOfMindAllowed;
  if (raw.returnShipping === "buyer" || raw.returnShipping === "seller" || raw.returnShipping === "seller_if_fault") {
    out.returnShipping = raw.returnShipping;
  }
  if (Array.isArray(raw.nonReturnableCategoryIds)) {
    out.nonReturnableCategoryIds = raw.nonReturnableCategoryIds.filter((c): c is string => typeof c === "string" && c.length > 0).slice(0, 200);
  }
  return out;
}

/**
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @return {Promise<ReturnSettings>} platform_settings/returns, cached for a minute.
 */
export async function loadReturnSettings(db: FirebaseFirestore.Firestore = admin.firestore()): Promise<ReturnSettings> {
  const raw = await cached("platform_settings/returns", 60_000,
    async () => (await db.collection("platform_settings").doc("returns").get()).data() || {});
  return parseReturnSettings(raw);
}

/** Why a buyer returns an item. Every reason but a change of mind is the seller's fault. */
export const RETURN_REASONS = {
  damaged: "Arrived damaged or broken",
  wrong_item: "Wrong item, size or colour",
  missing_items: "Parts or items missing",
  not_as_described: "Doesn't work or isn't as described",
  counterfeit: "Not genuine",
  changed_mind: "Changed my mind",
} as const;
export type ReturnReason = keyof typeof RETURN_REASONS;

/**
 * @param {string} reason A return reason.
 * @return {boolean} Whether it's the seller's fault (full refund, item not put back on sale).
 */
export function isFaultReason(reason: string): boolean {
  return reason in RETURN_REASONS && reason !== "changed_mind";
}

/**
 * Whether a product may be returned for a change of mind, as it is at purchase.
 * @param {object} product The product (returnable, categoryId).
 * @param {ReturnSettings} s The settings.
 * @return {boolean} Returnable.
 */
export function productReturnable(product: {returnable?: unknown; categoryId?: unknown}, s: ReturnSettings): boolean {
  if (product.returnable === false) return false;
  return !(typeof product.categoryId === "string" && s.nonReturnableCategoryIds.includes(product.categoryId));
}

/**
 * Whether the buyer may return the order for this reason. Faults always may;
 * a change of mind needs it allowed and every item returnable (lines bought
 * before the flag existed count as returnable).
 * @param {string} reason The reason.
 * @param {object[]} items The order's lines.
 * @param {ReturnSettings} s The settings.
 * @return {string | null} Why not, or null when allowed.
 */
export function returnRefusal(reason: string, items: Array<{returnable?: unknown}>, s: ReturnSettings): string | null {
  if (!(reason in RETURN_REASONS)) return "Choose why you're returning it";
  if (reason !== "changed_mind") return null;
  if (!s.changeOfMindAllowed) return "Items can only be returned if they're faulty, wrong or not as described";
  if (items.some((i) => i.returnable === false)) return "This order has items that can't be returned for a change of mind";
  return null;
}

/**
 * @param {string} reason The return reason.
 * @param {ReturnSettings} s The settings.
 * @return {"buyer" | "seller"} Who arranges and pays the postage back.
 */
export function whoShipsReturn(reason: string, s: ReturnSettings): "buyer" | "seller" {
  if (s.returnShipping === "seller_if_fault") return isFaultReason(reason) ? "seller" : "buyer";
  return s.returnShipping;
}

/**
 * When the window closes: windowDays after the handover, but never less than a
 * day from now (an order that auto-completes late still gets a day).
 * @param {number} handedOverMs When it was handed over (the delivery claim, else now).
 * @param {number} nowMs Now.
 * @param {ReturnSettings} s The settings.
 * @return {number} returnWindowEndsAt.
 */
export function windowEndsAt(handedOverMs: number, nowMs: number, s: ReturnSettings): number {
  return Math.max(handedOverMs + s.windowDays * DAY, nowMs + DAY);
}

/**
 * @param {number} nowMs Now.
 * @param {ReturnSettings} s The settings.
 * @return {number} When the seller must answer a request.
 */
export function respondByFrom(nowMs: number, s: ReturnSettings): number {
  return nowMs + s.respondHours * HOUR;
}

/**
 * @param {number} nowMs Now.
 * @param {ReturnSettings} s The settings.
 * @return {number} When the buyer must have sent an accepted return.
 */
export function sendByFrom(nowMs: number, s: ReturnSettings): number {
  return nowMs + s.sendBackDays * DAY;
}

/**
 * @param {number} nowMs Now.
 * @param {ReturnSettings} s The settings.
 * @return {number} When the seller must confirm it arrived.
 */
export function receiveByFrom(nowMs: number, s: ReturnSettings): number {
  return nowMs + s.receiveDays * DAY;
}

/** The standard hold on seller earnings after a release. */
export const EARNINGS_HOLD_MS = 48 * HOUR;

/**
 * How long to hold a seller's payout. An order that sat through a return window
 * has already been held since delivery, so its 48 hours count from then.
 * @param {number | null} deliveredMs When it was delivered (null: never in a window).
 * @param {number} nowMs Now.
 * @return {number} Milliseconds.
 */
export function payoutHoldMs(deliveredMs: number | null, nowMs: number): number {
  if (deliveredMs === null) return EARNINGS_HOLD_MS;
  return Math.max(0, deliveredMs + EARNINGS_HOLD_MS - nowMs);
}

/** States after delivery while the money is still held: the buyer may keep or return. */
export const RETURN_STATUSES = ["delivered", "return_requested", "return_accepted", "return_shipped"];

/** The deadline that runs in each returns state. */
export const RETURN_DEADLINE: Record<string, string> = {
  delivered: "returnWindowEndsAt",
  return_requested: "returnRespondBy",
  return_accepted: "returnSendBy",
  return_shipped: "returnReceiveBy",
};
