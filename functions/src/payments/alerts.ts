// =============================================================================
// ALERTS — things an admin should hear about now, not at the next look at the
// Treasury: new reconciliation mismatches, forged webhooks, attempts to push
// an account below zero, rate limits hit.
//
// raiseAlert only writes `admin_alerts/{kind}:{key}:{hour}`. One record per
// kind + key per hour: a repeat within the hour bumps its count instead of
// making a new record. The emailAdminAlert trigger (index.ts) emails each new
// record, so this module needs no email secret and is safe to call from any
// function, inside or after a transaction.
// =============================================================================

import {FieldValue, Firestore} from "firebase-admin/firestore";

export const ADMIN_ALERTS = "admin_alerts";

export type AlertKind =
  | "reconciliation"
  | "webhook_signature"
  | "negative_balance"
  | "rate_limited"
  | "refund_problem"
  | "email_failed"
  | "account_deletion"
  // Marketplace order lifecycle (spec 0009): a buyer's dispute, an order needing a person, a seller below the thresholds.
  | "order_dispute"
  | "order_stuck"
  | "seller_performance";

export interface AlertInput {
  kind: AlertKind;
  /** What it's about; repeats with the same kind + key within an hour are counted, not re-sent. */
  key: string;
  /** The email subject line. */
  subject: string;
  message: string;
  details?: Record<string, unknown>;
}

/**
 * Record an alert, or count a repeat of one already raised this hour.
 * @param {Firestore} db The Firestore instance.
 * @param {AlertInput} alert The alert.
 * @param {number} now The time, in ms (tests pass their own).
 * @return {Promise<boolean>} True when this made a new alert (one email goes out).
 */
export async function raiseAlert(db: Firestore, alert: AlertInput, now = Date.now()): Promise<boolean> {
  const hour = new Date(Math.floor(now / 3600_000) * 3600_000).toISOString().slice(0, 13);
  const id = `${alert.kind}:${alert.key}:${hour}`.replace(/\//g, "_").slice(0, 1400);
  const ref = db.collection(ADMIN_ALERTS).doc(id);
  return db.runTransaction(async (t) => {
    const snap = await t.get(ref);
    if (snap.exists) {
      t.update(ref, {count: FieldValue.increment(1), lastAt: FieldValue.serverTimestamp()});
      return false;
    }
    t.create(ref, {
      kind: alert.kind,
      key: alert.key,
      subject: alert.subject,
      message: alert.message,
      details: alert.details || {},
      count: 1,
      firstAt: FieldValue.serverTimestamp(),
      lastAt: FieldValue.serverTimestamp(),
      emailedAt: null,
      emailError: null,
    });
    return true;
  });
}
