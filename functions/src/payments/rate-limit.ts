// =============================================================================
// RATE LIMITS — how often one account may call a money function.
//
// Fixed windows counted in Firestore (`rate_limits/{action}:{subject}:{seconds}`),
// checked and bumped in one transaction so concurrent calls can't slip past.
// The limits sit well above normal use; hitting one is logged and raises an
// admin alert, because it usually means a script, not a person.
// =============================================================================

import {Firestore, Timestamp} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {raiseAlert} from "./alerts.js";

export const RATE_LIMITS = "rate_limits";

export interface RateRule {
  windowSeconds: number;
  max: number;
}

/** Limits per account, by action. */
export const RATE_RULES = {
  payment_init: [{windowSeconds: 60, max: 10}, {windowSeconds: 3600, max: 60}],
  payment_verify: [{windowSeconds: 60, max: 30}, {windowSeconds: 3600, max: 300}],
  wallet_pay: [{windowSeconds: 60, max: 10}, {windowSeconds: 3600, max: 60}],
  withdrawal: [{windowSeconds: 60, max: 3}, {windowSeconds: 86400, max: 10}],
  bank_lookup: [{windowSeconds: 60, max: 10}, {windowSeconds: 86400, max: 50}],
  delivery_pin: [{windowSeconds: 60, max: 10}, {windowSeconds: 3600, max: 30}],
  // Cancelling or declining marketplace orders (each one refunds).
  order_cancel: [{windowSeconds: 60, max: 10}, {windowSeconds: 3600, max: 60}],
  shipping_quote: [{windowSeconds: 60, max: 30}, {windowSeconds: 3600, max: 300}],
  // Tight enough that promo codes can't be guessed by trying them.
  promo_check: [{windowSeconds: 60, max: 10}, {windowSeconds: 3600, max: 60}],
  // Share-link visits, counted per account or, signed out, per IP address.
  promo_click: [{windowSeconds: 60, max: 20}, {windowSeconds: 3600, max: 200}],
  admin_money: [{windowSeconds: 60, max: 30}, {windowSeconds: 86400, max: 500}],
  admin_reconcile: [{windowSeconds: 600, max: 3}],
  event_cancel: [{windowSeconds: 3600, max: 5}],
  // Google Vision OCR on uploaded documents (KYC): a paid API, so a script can't run up the bill.
  document_ocr: [{windowSeconds: 60, max: 10}, {windowSeconds: 86400, max: 40}],
  // Becoming a promoter, counted per internet connection (IP), not per account, so one person
  // can't sign up a batch of promoter accounts.
  promoter_signup: [{windowSeconds: 3600, max: 3}, {windowSeconds: 86400, max: 5}],
} satisfies Record<string, RateRule[]>;

export type RateAction = keyof typeof RATE_RULES;

/** Thrown when a call would go over a limit; nothing was counted. */
export class RateLimitError extends Error {
  /** Seconds until the window that refused this call resets. */
  readonly retryAfterSeconds: number;

  /**
   * @param {number} retryAfterSeconds When to try again.
   */
  constructor(retryAfterSeconds: number) {
    super(`Too many requests. Please try again in ${retryAfterSeconds < 120 ? `${retryAfterSeconds} seconds` : `${Math.ceil(retryAfterSeconds / 60)} minutes`}.`);
    this.name = "RateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Count one call against every window for this action, or throw RateLimitError
 * (counting nothing) if any window is full.
 * @param {Firestore} db The Firestore instance.
 * @param {RateAction} action Which limit.
 * @param {string} subject Who is calling (a uid).
 * @param {number} now The time, in ms (tests pass their own).
 */
export async function enforceRateLimit(db: Firestore, action: RateAction, subject: string, now = Date.now()): Promise<void> {
  const rules: RateRule[] = RATE_RULES[action];
  const refs = rules.map((r) => db.collection(RATE_LIMITS).doc(`${action}:${subject}:${r.windowSeconds}`));

  const refusedFor = await db.runTransaction(async (t) => {
    const snaps = await Promise.all(refs.map((ref) => t.get(ref)));
    const windows = rules.map((rule, i) => {
      const start = Math.floor(now / (rule.windowSeconds * 1000)) * rule.windowSeconds * 1000;
      const data = snaps[i].data();
      const count = data?.windowStart === start ? Number(data.count) || 0 : 0;
      return {rule, start, count};
    });
    const full = windows.find((w) => w.count >= w.rule.max);
    if (full) return Math.max(1, Math.ceil((full.start + full.rule.windowSeconds * 1000 - now) / 1000));
    windows.forEach((w, i) => {
      t.set(refs[i], {
        action, subject, windowSeconds: w.rule.windowSeconds, windowStart: w.start, count: w.count + 1,
        // For a Firestore TTL policy on rate_limits.expiresAt, so old counters clean themselves up.
        expiresAt: Timestamp.fromMillis(w.start + w.rule.windowSeconds * 2000),
      });
    });
    return 0;
  });

  if (refusedFor > 0) {
    logger.warn(`🚦 Rate limit: ${action} refused for ${subject} (retry in ${refusedFor}s)`);
    await raiseAlert(db, {
      kind: "rate_limited",
      key: `${action}:${subject}`,
      subject: `Rate limit hit: ${action}`,
      message: `Account ${subject} hit the ${action} limit. Repeated hits usually mean a script or abuse; check this account's recent activity.`,
      details: {action, subject},
    }).catch((err) => logger.error("❌ Could not raise rate-limit alert:", err));
    throw new RateLimitError(refusedFor);
  }
}
