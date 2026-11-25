// =============================================================================
// PAYSTACK WEBHOOK
//
// 1. paystackWebhook (HTTPS): checks the HMAC signature, stores the event once
//    in `paystack_events`, answers 200 immediately. It does no money work, so
//    Paystack never times out and retries because of our processing.
// 2. processPaystackEvent (Firestore trigger, retried on failure): fulfils the
//    payment through fulfillPayment, which re-reads the charge from Paystack.
// 3. reconcilePendingPayments (scheduled): re-checks payments still pending,
//    so a missed or delayed webhook can never leave a customer charged and
//    unserved.
//
// Point Paystack at the deployed paystackWebhook URL (Dashboard → Settings →
// API Keys & Webhooks), once per mode (test and live).
// =============================================================================

import {createHash} from "crypto";
import {FieldValue, Timestamp, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onDocumentCreated} from "firebase-functions/v2/firestore";
import {onRequest} from "firebase-functions/v2/https";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {raiseAlert} from "./alerts.js";
import {settleRefundByReference} from "./event-refunds.js";
import {settleConsultationRefundByReference} from "./consultation-refunds.js";
import {settleProductRefundByReference} from "./marketplace-card-refunds.js";
import {fulfillPayment, isFulfillablePurpose, purposeOf} from "./fulfillment.js";
import {isValidPaystackSignature} from "./paystack/signature.js";
import {settleTransfer} from "./payouts.js";

const REGION = "us-central1";
const EVENTS = "paystack_events";
// Paystack's published webhook source IPs. Logged, not enforced: the HMAC
// signature is the real check, and Google's front end can rewrite req.ip.
const PAYSTACK_IPS = new Set(["52.31.139.75", "52.49.173.169", "52.214.14.220"]);
const EVENT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RECONCILE_MIN_AGE_MS = 10 * 60 * 1000;
const RECONCILE_MAX_AGE_MS = 48 * 60 * 60 * 1000;

/**
 * Keep what we need from a webhook's `data`, dropping the reusable card
 * authorization code and other card details we have no reason to store.
 * @param {unknown} data The event's data object.
 * @return {Record<string, unknown>} A copy safe to persist.
 */
function sanitizeEventData(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object") return {};
  const {authorization, customer, ...rest} = data as Record<string, unknown> & {
    authorization?: Record<string, string | undefined>;
    customer?: {email?: string};
  };
  return {
    ...rest,
    card: authorization ? {
      last4: authorization.last4 || null,
      bank: authorization.bank || null,
      brand: authorization.brand || null,
      channel: authorization.channel || null,
    } : null,
    customerEmail: customer?.email || null,
  };
}

export const paystackWebhook = onRequest(
  {region: REGION, secrets: ["PAYSTACK_SECRET_KEY"], maxInstances: 10, cors: false},
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("Method not allowed");
      return;
    }

    const rawBody: Buffer | undefined = req.rawBody;
    const ip = String(req.headers["x-forwarded-for"] || req.ip || "").split(",")[0].trim();
    if (!rawBody || !isValidPaystackSignature(rawBody, req.get("x-paystack-signature"), process.env.PAYSTACK_SECRET_KEY || "")) {
      logger.warn(`🚫 Rejected Paystack webhook with a bad signature from ${ip || "unknown ip"}`);
      await raiseAlert(getFirestore(), {
        kind: "webhook_signature",
        key: "paystack",
        subject: "Paystack webhook rejected: bad signature",
        message: `A request to the Paystack webhook from ${ip || "an unknown IP"} failed the signature check and was rejected. ` +
          "Right after a Paystack key change this is expected for a few minutes; otherwise someone may be forging payment notifications.",
        details: {ip: ip || null, paystackIp: PAYSTACK_IPS.has(ip)},
      }).catch((err) => logger.error("❌ Could not raise webhook alert:", err));
      res.status(401).send("Invalid signature");
      return;
    }
    if (ip && !PAYSTACK_IPS.has(ip)) logger.warn(`⚠️ Signed Paystack webhook from unlisted IP ${ip}`);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let payload: any;
    try {
      payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
      res.status(400).send("Invalid JSON");
      return;
    }

    // Paystack sends no event id; the body hash dedupes its retries.
    const eventId = createHash("sha256").update(rawBody).digest("hex");
    try {
      await getFirestore().collection(EVENTS).doc(eventId).create({
        eventId,
        event: String(payload?.event || "unknown"),
        // refund.* events carry the original charge as transaction_reference.
        reference: String(payload?.data?.reference || payload?.data?.transaction_reference || ""),
        data: sanitizeEventData(payload?.data),
        status: "received",
        attempts: 0,
        sourceIp: ip || null,
        receivedAt: FieldValue.serverTimestamp(),
      });
    } catch (err) {
      // 6 = ALREADY_EXISTS: a retry of an event we already have.
      if ((err as {code?: number}).code !== 6) {
        logger.error("❌ Could not store Paystack event:", err);
        res.status(500).send("Could not store event");
        return;
      }
    }
    res.status(200).send("ok");
  }
);

export const processPaystackEvent = onDocumentCreated(
  {document: `${EVENTS}/{eventId}`, region: REGION, secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"], maxInstances: 5, retry: true},
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data();
    if (data.status !== "received") return;

    const receivedAt = (data.receivedAt as Timestamp | undefined)?.toMillis() || Date.now();
    if (Date.now() - receivedAt > EVENT_MAX_AGE_MS) {
      logger.error(`❌ Giving up on Paystack event ${snap.id} (${data.event} ${data.reference}) after 24h`);
      await snap.ref.update({status: "expired", processedAt: FieldValue.serverTimestamp()});
      return;
    }

    try {
      let status = "ignored";
      let detail: Record<string, unknown> = {};
      if (data.event === "charge.success" && data.reference) {
        const result = await fulfillPayment(getFirestore(), data.reference, "webhook");
        detail = {fulfillment: result.status, purpose: result.purpose, reason: result.reason || null};
        status = {
          fulfilled: "processed",
          already_fulfilled: "processed",
          not_paid: "not_paid",
          flagged: "flagged",
          unsupported: "deferred",
          unknown_reference: "ignored",
        }[result.status];
      } else if (String(data.event).startsWith("transfer.") && data.reference) {
        // Withdrawal payouts: settleTransfer re-checks the transfer with Paystack.
        const withdrawalStatus = await settleTransfer(getFirestore(), data.reference);
        detail = {withdrawalStatus};
        status = withdrawalStatus === "unknown" ? "ignored" : "processed";
      } else if (String(data.event).startsWith("refund.") && data.reference) {
        // Event cancellation refunds, then consultation card refunds; each re-checks the
        // refund with Paystack rather than trusting the webhook body.
        let refundStatus = await settleRefundByReference(getFirestore(), data.reference);
        if (refundStatus === "unknown") refundStatus = await settleConsultationRefundByReference(getFirestore(), data.reference);
        if (refundStatus === "unknown") refundStatus = await settleProductRefundByReference(getFirestore(), data.reference);
        detail = {refundStatus};
        status = refundStatus === "unknown" ? "ignored" : "processed";
      } else {
        detail = {note: "event type not handled yet"};
      }
      await snap.ref.update({status, detail, attempts: FieldValue.increment(1), processedAt: FieldValue.serverTimestamp()});
    } catch (err) {
      logger.error(`❌ Paystack event ${snap.id} failed; will retry:`, err);
      await snap.ref.update({attempts: FieldValue.increment(1), lastError: String((err as Error)?.message || err)});
      throw err;
    }
  }
);

export const reconcilePendingPayments = onSchedule(
  {schedule: "every 30 minutes", timeZone: "Africa/Lagos", region: REGION, secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"], maxInstances: 1},
  async () => {
    const db = getFirestore();
    const pending = await db.collection("payments").where("status", "==", "pending").limit(300).get();
    const now = Date.now();
    const counts: Record<string, number> = {};

    for (const doc of pending.docs) {
      const payment = doc.data();
      const createdAt = (payment.createdAt as Timestamp | undefined)?.toMillis();
      if (!createdAt || now - createdAt < RECONCILE_MIN_AGE_MS || now - createdAt > RECONCILE_MAX_AGE_MS) continue;
      if (!isFulfillablePurpose(purposeOf(payment))) continue;
      try {
        const result = await fulfillPayment(db, doc.id, "reconcile");
        counts[result.status] = (counts[result.status] || 0) + 1;
        if (result.status === "fulfilled") {
          logger.warn(`⚠️ Reconciler fulfilled ${doc.id}: the webhook and callback both missed it`);
        }
      } catch (err) {
        counts.error = (counts.error || 0) + 1;
        logger.warn(`⚠️ Reconcile of ${doc.id} failed:`, err);
      }
    }
    logger.log("🧾 Payment reconciliation run:", counts);
  }
);
