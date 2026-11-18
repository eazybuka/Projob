// Must stay the first import: sets the runtime defaults before any module defines a function.
import {HOT_OPTIONS} from "./options.js";
import * as admin from "firebase-admin";
import * as crypto from "crypto";
import {extractExpiryDate} from "./shared/document-dates.js";
import {onDocumentCreated, onDocumentUpdated} from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {onCall} from "firebase-functions/https";
import {HttpsError} from "firebase-functions/v2/https";
import {StreamClient} from "@stream-io/node-sdk";
import type {ImageAnnotatorClient} from "@google-cloud/vision";
import {PLATFORM_ACCOUNTS, providerPendingAccount, userWalletAccount} from "./payments/ledger/index.js";
import {EntryBuilder, WalletLeg, escrowAccountFor, moveMoney, toKobo, vatOnRetainedKobo} from "./payments/wallets.js";
import {setPayoutNotifier} from "./payments/payouts.js";
import {recordEarningsHold} from "./payments/holds.js";
import {registerPurposeHandler} from "./payments/fulfillment.js";
import {makeWalletTopUpHandler} from "./payments/handlers/wallet-topup.js";
import {getAccountLedger, getTreasurySummary} from "./payments/treasury.js";
import {resolveException, runLedgerReconciliation} from "./payments/reconciliation.js";
import {approveAdjustment, proposeAdjustment, rejectAdjustment} from "./payments/adjustments.js";
import {ADMIN_ALERTS} from "./payments/alerts.js";
import {FLAT_TRANSPORTATION_FEE, CONSULTATION_VAT, CONSULTATION_TRANSPORT_MAINTENANCE_FEE, MIN_HOURS, MAX_HOURS, DEFAULT_CONSULTATION_RATE, consultationExpertPayout, consultationCharges, consultationLateRefund, CONSULTATION_LATE_EXPERT_FEE_RATE} from "./shared/pricing.js";
import {START_OTP_MAX_ATTEMPTS, parseServiceDateTime, CALL_JOIN_EARLY_GRACE_MIN, parseDurationToMinutes, minutesToTimeStr, toWatInstant, curfewViolation} from "./shared/scheduling.js";
import {buildBaseEmail, escapeHtml, sendMailWithRetry, sendUserEmail} from "./shared/email.js";
import {distanceKm, expertiseQueryKeys, geohashRanges} from "./shared/indexing.js";
import {PHONE_CODE_CHANNELS, PhoneCodeChannel, TERMII_SECRETS, sendPhoneCode} from "./shared/termii.js";
import {persistInAppNotification, sendPushNotification, sendInAppNotificationAndPush} from "./shared/notifications.js";
import {consultationCancellationTerms} from "./shared/cancellation.js";
import {requireFeature} from "./shared/features.js";
import {canRefundToCard, setCardRefundNotifier, startConsultationCardRefund} from "./payments/consultation-refunds.js";
import {expertPrivateRef} from "./shared/expert-private.js";
import {DEFAULT_APP_URL, PRODUCTION_ORIGINS} from "./payments/callback-url.js";
import {ALERT_RECIPIENT_UID, verifyAdminAuth, guardMoneyCall, requireAdmin, treasuryError} from "./payments/guards.js";
import {cancelEvent as cancelEventAndQueueRefunds, setRefundNotifier, startOrderRefund} from "./payments/event-refunds.js";

// Paystack webhook, its event processor and the pending-payment reconciler.
export {paystackWebhook, processPaystackEvent, reconcilePendingPayments} from "./payments/webhook.js";
// Moves provider earnings out of the 48-hour hold into their wallets.
export {releaseProviderEarnings} from "./payments/holds.js";
// Re-checks withdrawals whose Paystack transfer result hasn't arrived.
export {reconcilePayouts} from "./payments/payouts.js";
// Pays event organisers for ticket sales once their event has ended.
export {settleEventPayouts} from "./payments/event-payouts.js";
// Service bookings: card payment, order creation and its confirmation.
export {initializePayment, verifyPayment} from "./payments/service-payments.js";
// Consultation bookings: card payment and its confirmation.
export {initializeConsultationPayment, verifyConsultationPayment} from "./payments/consultation-payments.js";
// Course purchases: card payment and its confirmation.
export {initializeCoursePayment, verifyCoursePayment} from "./payments/course-payments.js";
// Event tickets: card payment, free tickets and gate check-in.
export {initializeTicketPayment, verifyTicketPayment, claimFreeTicket, validateAndCheckInTicket} from "./payments/tickets.js";
// Marketplace checkout, card payment, delivery PIN, receipt and admin settlement.
export {placeProductOrder, quoteShipping, validatePromoCode, confirmProductOrderReceived, verifyProductDeliveryPin, adminSettleProductOrder, adminRefundDeliveredProductOrder, verifyMarketplacePayment} from "./payments/marketplace.js";
export {registerPromoter, setPromoterStatus} from "./promoters/profiles.js";
export {
  upsertPromoCampaign, joinPromoCampaign, invitePromoter, respondPromoInvite, removePromoterFromCampaign, trackPromoClick,
  endExpiredPromoCampaigns, rollupPromoClicks,
} from "./promoters/campaigns.js";
// Query-only fields (expertiseKeys, locationGeohash, searchTerms), the expert directory stats, and their backfill.
export {
  onFieldExpertIndexed, onProviderLocationIndexed, onProductIndexed, refreshExpertDirectoryStats, runIndexBackfill,
} from "./index-maintenance.js";
export {onPromoAttributionWritten} from "./promoters/notifications.js";
// Sends the emails sendUserEmail queues (retries, dead letters, alerts).
export {processMailQueue} from "./mail-queue.js";
// Landing page contact form.
export {submitContactMessage} from "./contact.js";
// Chat threads are created and joined only through openConversation (conversations.ts).
export {openConversation} from "./conversations.js";
// Marketplace "Verified" badge follows users/{uid}.verified.
export {syncSellerVerification} from "./seller-verification.js";
// publicProfiles/{uid}: the whitelisted public side of a provider's users doc.
export {syncPublicProfile} from "./public-profile.js";
export {onVerificationReviewed} from "./verification-review.js";
export {submitProductReview} from "./product-reviews.js";
// Wallet top-up (card) and paying from the wallet.
export {initializeWalletTopUp, verifyWalletTopUp, payWithWallet} from "./payments/wallet-callables.js";
// Provider bank list, account check and withdrawals; admin approve/reject.
export {getNigerianBanks, resolveBankAccount, requestWithdrawal, approveWithdrawal, rejectWithdrawal} from "./payments/withdrawal-callables.js";
// Daily check that the ledger, displayed wallets and Paystack agree.
export {reconcileLedgerDaily} from "./payments/reconciliation.js";
// Refunds every paid ticket order of a cancelled event to the buyer's card.
export {processEventRefundsJob} from "./payments/event-refunds.js";
// Consultation card refunds: start, retry and re-check (consultation-refunds.ts).
export {processConsultationCardRefundsJob} from "./payments/consultation-refunds.js";

// Runtime options (CPU, instance caps) are set in ./options.js, imported first above.

admin.initializeApp();

const firestore = admin.firestore();
firestore.settings({
  ignoreUndefinedProperties: true,
});


const DEMO_MODE = false;

// How long before a physical consultation the expert may mark themselves en route.
const EN_ROUTE_EARLIEST_HOURS = 3;

/**
 * Check and record an idempotency key to prevent duplicate processing of offline sync queue items.
 * Each Cloud Functions callable that can be queued offline MUST check this before processing.
 * On duplicate calls (same idempotency_key), returns the cached result from the prior execution.
 * @param {string} idempotencyKey UUID from the offline sync queue (sync_queue_id)
 * @param {any} callableData The payload containing the idempotency_key field
 * @return {Promise<{isDuplicate: boolean, cachedResult?: any}>} Whether this is a duplicate call
 */
async function checkIdempotency(
  idempotencyKey: string,
  callableData: any
): Promise<{isDuplicate: boolean; cachedResult?: any}> {
  if (!idempotencyKey) {
    return {isDuplicate: false};
  }

  const idempotencyDoc = firestore.collection("idempotencyKeys").doc(idempotencyKey);
  const snap = await idempotencyDoc.get();

  if (snap.exists) {
    // Duplicate: return cached result from prior execution
    logger.log(`[idempotency] Duplicate call detected for key: ${idempotencyKey}`);
    return {
      isDuplicate: true,
      cachedResult: snap.data()?.result,
    };
  }

  // First call: record the key with a TTL (24 hours)
  await idempotencyDoc.set({
    idempotencyKey,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    expiresAt: admin.firestore.Timestamp.now().toMillis() + 24 * 60 * 60 * 1000,
    result: null, // Will be updated after successful execution
  });

  return {isDuplicate: false};
}

/**
 * Store the result of an idempotent call for future duplicate checks.
 * MUST be called after successful execution of a callable that uses checkIdempotency.
 * @param {string} idempotencyKey UUID from the offline sync queue
 * @param {any} result The result/return value to cache
 */
async function storeIdempotencyResult(
  idempotencyKey: string,
  result: any
): Promise<void> {
  if (!idempotencyKey) return;

  const idempotencyDoc = firestore.collection("idempotencyKeys").doc(idempotencyKey);
  await idempotencyDoc.update({
    result,
    completedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  logger.log(`[idempotency] Stored result for key: ${idempotencyKey}`);
}

// Search radius progressive expansion logic:
// Initial discovery radius is 10km. If not found or unaccepted, automatically extends to 15km.
const INITIAL_SEARCH_RADIUS_KM = 10;
const EXTENDED_SEARCH_RADIUS_KM = 15;

// Service execution and late fee policies
const CLIENT_FREE_GRACE_PERIOD_MS = 5 * 60 * 1000; // 5-minute free grace period for arriving clients
const CLIENT_NO_SHOW_THRESHOLD_MS = 25 * 60 * 1000; // Services marked as no-show if clients fail to arrive within 25 min
const CLIENT_LATE_FEE_PER_MIN_NGN = 100; // Late fees apply to clients arriving after 5-min grace (₦100/min)
const CLIENT_MAX_BILLABLE_LATE_MINUTES = 20; // 25 min max - 5 min grace = 20 billable minutes (max ₦2,000)

const PROVIDER_FREE_WAITING_TIME_MS = 2 * 60 * 1000; // Providers receive a 2-minute free waiting time before late fees apply
const PROVIDER_LATE_WINDOW_MS = 25 * 60 * 1000; // 25-minute late window (incurs 10% fine)
const PROVIDER_AUTO_CANCEL_MS = 30 * 60 * 1000; // Services automatically cancelled if providers fail to arrive within 30 min
const PROVIDER_LATE_FINE_PERCENTAGE = 0.10; // Providers arriving within late window incur a 10% fine deducted from fee

// Messaging access control: terminal service states where messaging is disabled
const RESOLVED_SERVICE_STATUSES = [
  'completed',
  'approved',
  'cancelled_client_no_show',
  'cancelled_provider_no_show',
  'cancelled_by_client',
  'cancelled',
  'refunded',
  'disputed',
];

const isServiceResolved = (status: string): boolean => RESOLVED_SERVICE_STATUSES.includes(status);

const EMAIL_RATE_LIMIT_COOLDOWN_MS = 60 * 1000; // matches the client's existing 60s OTP resend cooldown
const EMAIL_RATE_LIMIT_FINGERPRINT_DAILY_CAP = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Throws HttpsError('resource-exhausted', ...) if the recipient (and, if given,
 * the device fingerprint) has sent this email type too recently or too often
 * today. Two independent counters so a device spamming many different emails
 * is caught even though each individual recipient is under their own cap.
 * @param {string} type The email type being rate-limited (e.g. "passwordReset").
 * @param {string} recipientKey The recipient identity to key the counter on.
 * @param {number} recipientDailyCap Max sends per recipient per rolling 24h window.
 * @param {string} [fingerprintId] Optional device fingerprint for a second, independent cap.
 * @param {number} [cooldownMs] Minimum gap between sends to the same key (default 60s).
 * @return {Promise<void>} Resolves if under the limit; throws otherwise.
 */
async function checkEmailRateLimit(
  type: string,
  recipientKey: string,
  recipientDailyCap: number,
  fingerprintId?: string,
  cooldownMs: number = EMAIL_RATE_LIMIT_COOLDOWN_MS
): Promise<void> {
  const now = Date.now();

  const checkAndBump = async (docId: string, dailyCap: number) => {
    const ref = firestore.collection("emailRateLimits").doc(docId);
    await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.data();

      if (data?.lastSentAt && now - data.lastSentAt < cooldownMs) {
        throw new HttpsError("resource-exhausted", "Please wait a moment before requesting this again.");
      }

      const windowStillOpen = !!data?.windowStart && now - data.windowStart < DAY_MS;
      const count = windowStillOpen ? data!.count : 0;
      if (count >= dailyCap) {
        throw new HttpsError("resource-exhausted", "Too many requests. Please try again later.");
      }

      tx.set(ref, {
        lastSentAt: now,
        windowStart: windowStillOpen ? data!.windowStart : now,
        count: count + 1,
      });
    });
  };

  await checkAndBump(`${type}_${recipientKey}`, recipientDailyCap);
  if (fingerprintId) {
    await checkAndBump(`${type}_fp_${fingerprintId}`, EMAIL_RATE_LIMIT_FINGERPRINT_DAILY_CAP);
  }
}

/**
 * Send the automated payment request email when a provider accepts a booking.
 * @param {string} userEmail The client's email address.
 * @param {string} userName The client's display name.
 * @param {string} requestId The service request ID (linked in the payment URL).
 * @param {string} providerName The accepting provider's display name.
 * @param {string} serviceTitle The booked service's title.
 * @param {number} amount The total amount due, in naira.
 * @param {string} scheduledDate The booking's scheduled date.
 * @param {string} scheduledTime The booking's scheduled time.
 * @return {Promise<void>} Resolves once the email is sent.
 */
async function sendPendingPaymentEmail(
  userEmail: string,
  userName: string,
  requestId: string,
  providerName: string,
  serviceTitle: string,
  amount: number,
  scheduledDate: string,
  scheduledTime: string
): Promise<void> {
  try {
    const appUrl = PRODUCTION_ORIGINS[0] || DEFAULT_APP_URL;
    const paymentUrl = `${appUrl}/services/payment-summary?requestId=${requestId}`;

    const mailOptions = {
      from: "EazyBuka <eazybuka@gmail.com>",
      to: userEmail,
      subject: "🎉 Provider Matched! Complete your payment to confirm your booking - EazyBuka",
      html: `
            <!DOCTYPE html>
            <html>
              <head>
                <style>
                  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #1e293b; margin: 0; padding: 0; background-color: #f8fafc; }
                  .container { max-width: 600px; margin: 20px auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
                  .header { background: linear-gradient(135deg, #FFDB58 0%, #F59E0B 100%); padding: 32px 24px; text-align: center; }
                  .header h1 { margin: 0; color: #0f172a; font-size: 24px; font-weight: 800; letter-spacing: -0.5px; }
                  .content { padding: 32px 28px; }
                  .highlight-card { background: #fffbeb; border: 1px solid #fde68a; border-radius: 12px; padding: 20px; margin: 24px 0; }
                  .btn { display: block; text-align: center; background: #FFDB58; color: #0f172a; font-weight: 800; font-size: 15px; padding: 14px 28px; border-radius: 12px; text-decoration: none; margin-top: 24px; box-shadow: 0 2px 4px rgba(0,0,0,0.08); }
                  .footer { padding: 20px 28px; background: #f8fafc; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
                </style>
              </head>
              <body>
                <div class="container">
                  <div class="header">
                    <h1>Provider Matched! 🎉</h1>
                  </div>
                  <div class="content">
                    <p style="font-size: 16px; font-weight: 600; color: #0f172a;">Hi ${userName},</p>
                    <p>Great news! <strong>${providerName}</strong> has accepted your booking request and is reserved for your schedule.</p>
                    <div class="highlight-card">
                      <div style="font-size: 13px; font-weight: 700; color: #92400e; text-transform: uppercase; margin-bottom: 12px;">Booking Details</div>
                      <div style="margin-bottom: 6px;"><strong>Service:</strong> ${serviceTitle}</div>
                      <div style="margin-bottom: 6px;"><strong>Assigned Pro:</strong> ${providerName}</div>
                      <div style="margin-bottom: 6px;"><strong>Scheduled Time:</strong> ${scheduledDate} at ${scheduledTime}</div>
                      <div style="margin-top: 10px; font-size: 18px; font-weight: 800; color: #0f172a;">Total: ₦${Number(amount).toLocaleString("en-NG")}</div>
                    </div>
                    <p style="font-size: 14px; color: #475569;">Please complete your payment now to secure and confirm your appointment before your reservation window expires.</p>
                    <a href="${paymentUrl}" class="btn">Complete Payment Now →</a>
                    <p style="font-size: 12px; color: #94a3b8; text-align: center; margin-top: 16px;">Protected by EazyBuka Escrow. Funds are released only after your service is completed and approved.</p>
                  </div>
                  <div class="footer">
                    &copy; ${new Date().getFullYear()} EazyBuka Inc. All rights reserved.
                  </div>
                </div>
              </body>
            </html>
            `,
    };

    await sendMailWithRetry(mailOptions);
    logger.log(`✅ Pending payment notification email sent to ${userEmail} for request ${requestId}`);
  } catch (error: any) {
    logger.error(`❌ Failed to send pending payment email to ${userEmail}:`, error.message);
  }
}

/**
 * Send the automated payment reminder email during the scheduler countdown.
 * @param {string} userEmail The client's email address.
 * @param {string} userName The client's display name.
 * @param {string} requestId The service request ID (linked in the payment URL).
 * @param {string} remainingText Human-readable time remaining (e.g. "2 minutes").
 * @return {Promise<void>} Resolves once the email is sent.
 */
async function sendPaymentReminderEmail(
  userEmail: string,
  userName: string,
  requestId: string,
  remainingText: string
): Promise<void> {
  try {
    const appUrl = PRODUCTION_ORIGINS[0] || DEFAULT_APP_URL;
    const paymentUrl = `${appUrl}/services/payment-summary?requestId=${requestId}`;

    const mailOptions = {
      from: "EazyBuka <eazybuka@gmail.com>",
      to: userEmail,
      subject: "⏰ Action Required: Complete payment for your EazyBuka booking",
      html: `
            <!DOCTYPE html>
            <html>
              <head>
                <style>
                  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #1e293b; margin: 0; padding: 0; background-color: #f8fafc; }
                  .container { max-width: 600px; margin: 20px auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
                  .header { background: #ef4444; padding: 24px; text-align: center; color: white; }
                  .header h1 { margin: 0; font-size: 20px; font-weight: 800; }
                  .content { padding: 32px 28px; }
                  .btn { display: block; text-align: center; background: #FFDB58; color: #0f172a; font-weight: 800; font-size: 15px; padding: 14px 28px; border-radius: 12px; text-decoration: none; margin-top: 24px; }
                  .footer { padding: 20px 28px; background: #f8fafc; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
                </style>
              </head>
              <body>
                <div class="container">
                  <div class="header">
                    <h1>⏰ Complete Your Payment</h1>
                  </div>
                  <div class="content">
                    <p style="font-size: 16px; font-weight: 600; color: #0f172a;">Hi ${userName},</p>
                    <p>You have <strong>${remainingText}</strong> remaining to complete payment for your EazyBuka service booking.</p>
                    <p>If payment is not completed within this time, your reserved service provider will be released and the booking will be automatically cancelled.</p>
                    <a href="${paymentUrl}" class="btn">Pay Now to Confirm Booking →</a>
                  </div>
                  <div class="footer">
                    &copy; ${new Date().getFullYear()} EazyBuka Inc.
                  </div>
                </div>
              </body>
            </html>
            `,
    };

    await sendMailWithRetry(mailOptions);
    logger.log(`✅ Payment reminder email sent to ${userEmail} for request ${requestId}`);
  } catch (error: any) {
    logger.error(`❌ Failed to send reminder email to ${userEmail}:`, error.message);
  }
}

// Payment reminder cadence after a provider accepts. Two nudges then a hard
// cancel: reminder 1, reminder 2, then release the provider. The *_TEXT values
// are the time the user still has left at each reminder (expiry minus milestone).
const TIMING = DEMO_MODE ?
  {
    // Short timings for local testing (1 min, 2 min, cancel at 3 min).
    PAYMENT_REMINDER_1_AFTER_MS: 1 * 60 * 1000,
    PAYMENT_REMINDER_2_AFTER_MS: 2 * 60 * 1000,
    PAYMENT_EXPIRY_AFTER_MS: 3 * 60 * 1000,
    PAYMENT_REMINDER_1_TEXT: "2 minutes",
    PAYMENT_REMINDER_2_TEXT: "1 minute",
    PROVIDER_REMINDER_BEFORE_MS: 5 * 60 * 1000,
    SCHEDULER_PAYMENT: "every 1 minutes",
    SCHEDULER_REMINDER: "every 2 minutes",
    // Auto-approve a completed order after this long with no user action.
    AUTO_APPROVE_AFTER_MS: 3 * 60 * 1000,
    SCHEDULER_AUTO_APPROVE: "every 1 minutes",
  } :
  {
    // Real production cadence: remind at 10 min, again at 20 min, cancel at 30 min.
    PAYMENT_REMINDER_1_AFTER_MS: 10 * 60 * 1000,
    PAYMENT_REMINDER_2_AFTER_MS: 20 * 60 * 1000,
    PAYMENT_EXPIRY_AFTER_MS: 30 * 60 * 1000,
    PAYMENT_REMINDER_1_TEXT: "20 minutes",
    PAYMENT_REMINDER_2_TEXT: "10 minutes",
    PROVIDER_REMINDER_BEFORE_MS: 30 * 60 * 1000,
    SCHEDULER_PAYMENT: "every 2 minutes",
    SCHEDULER_REMINDER: "every 15 minutes",
    // Auto-approve a completed order after 24h with no user action.
    AUTO_APPROVE_AFTER_MS: 24 * 60 * 60 * 1000,
    SCHEDULER_AUTO_APPROVE: "every 15 minutes",
  };

// How early before its scheduled dueDate a provider may mark a job "started".
// Relaxed to 60 minutes so providers arriving early can start once Doorstep OTP is entered.
const SERVICE_START_GRACE_MS = 60 * 60 * 1000;

// =============================================================================
// The single window an expert has to accept a consultation request. Shared by
// the incomingConsultations expiresAt (Function 1) AND the no-experts sweep
// (notifyUserNoFieldExperts), so the two never disagree (spec 0004 invariant).
const MATCH_WINDOW_MS = 1 * 60 * 1000; // 1 minute

/**
 * Compute a consultation quote as hours × ratePerHour + VAT + Maintenance + (Transport if physical).
 * Maintenance (2.5%) is a company service fee deducted from the consultation rate.
 * For physical consultations, also add flat transport fee (₦5,000).
 * `quotedAmount` is rounded to the nearest whole naira exactly once, here at
 * create time; every later step reads that stored integer (Paystack kobo and
 * the order total), never re-rounds.
 * @param {number} hours The consultation duration in hours.
 * @param {number} ratePerHour The field expert's hourly rate, in naira.
 * @param {boolean} isPhysical Whether this is a physical (not online) consultation.
 * @return {{quotedSubtotal: number, quotedVat: number, maintenanceFee?: number, transportFee?: number, quotedAmount: number}} The computed quote breakdown.
 */
function computeConsultationQuote(hours: number, ratePerHour: number, isPhysical = false): {
    quotedSubtotal: number;
    quotedVat: number;
    maintenanceFee?: number;
    transportFee?: number;
    quotedAmount: number;
} {
  const quotedSubtotal = hours * ratePerHour;
  const quotedVat = Math.round(quotedSubtotal * CONSULTATION_VAT);
  const maintenanceFee = Math.round(quotedSubtotal * CONSULTATION_TRANSPORT_MAINTENANCE_FEE);

  let transportFee = 0;
  // Physical consultations include flat transport fee
  if (isPhysical) {
    transportFee = FLAT_TRANSPORTATION_FEE;
  }

  const quotedAmount = Math.round(quotedSubtotal + quotedVat + maintenanceFee + transportFee);
  return {quotedSubtotal, quotedVat, maintenanceFee, transportFee, quotedAmount};
}

// =============================================================================
// 📋 STATUS REFERENCE
// ─────────────────────────────────────────────────────────────────────────────
//  serviceRequests.status:
//    "pending" → "accepted" → "confirmed" → "cancelled" | "no_providers_available"
//
//  serviceRequests.paymentStatus:
//    "unpaid" → "paid"
//
//  orders.orderStatus:
//    "confirmed"         → payment done, order created
//    "provider_en_route" → provider heading to client
//    "service_started"   → service underway
//    "completed"         → provider marked done
//    "approved"          → client approved completion
// =============================================================================

// =============================================================================
// 🔧 HELPERS
// =============================================================================

/**
 * Compute the straight-line (haversine) distance between two coordinates.
 * @param {number} lat1 First point's latitude.
 * @param {number} lon1 First point's longitude.
 * @param {number} lat2 Second point's latitude.
 * @param {number} lon2 Second point's longitude.
 * @return {number} The distance in kilometers.
 */
function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * (Math.PI / 180)) *
        Math.cos(lat2 * (Math.PI / 180)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Check whether a provider's verified services cover the exact
 * serviceId → subcategoryId → subServiceId requested.
 * @param {any} requestedService The requested service selection.
 * @param {any[]} providerVerifiedServices The provider's verified services array.
 * @return {boolean} True if the provider offers the exact requested service.
 */
function checkServiceMatch(requestedService: any, providerVerifiedServices: any[]): boolean {
  const requestServiceId = requestedService.serviceId || "";
  const requestSubcategoryId = requestedService.subcategoryId || "";
  const requestSubServiceId = requestedService.subServiceId || "";

  for (const verifiedService of providerVerifiedServices) {
    const providerServiceId = verifiedService.id || "";
    if (providerServiceId !== requestServiceId) continue;

    if (verifiedService.subcategories && Array.isArray(verifiedService.subcategories)) {
      for (const subcategory of verifiedService.subcategories) {
        if ((subcategory.id || "") !== requestSubcategoryId) continue;
        if (subcategory.subServices && Array.isArray(subcategory.subServices)) {
          const match = subcategory.subServices.some(
            (s: any) => (s.id || "") === requestSubServiceId
          );
          if (match) return true;
        }
      }
    }
  }
  return false;
}

// =============================================================================
// FUNCTION 1: Notify nearby providers when a service request is created
// =============================================================================
export const notifyNearbyProviders = onDocumentCreated(
  {document: "serviceRequests/{requestId}", region: "us-central1"},
  async (event) => {
    logger.log("🚀 notifyNearbyProviders triggered");
    const snapshot = event.data;
    if (!snapshot) return;

    const request = snapshot.data();
    const requestId = event.params.requestId;

    try {
      if (!request.services?.length || !request.userLocation?.latitude || !request.userLocation?.longitude) {
        logger.error("❌ Invalid request data");
        return;
      }

      // NOTE: We intentionally query on role only. Filtering `locationEnabled == true`
      // at the query level silently excludes any provider document that is simply
      // MISSING the field (or stores it as a non-boolean), which made the function
      // report "no providers" without notifying anyone. We now evaluate location
      // opt-out in code below and log every skip reason.
      //
      // Only providers within the search radius are read: geohash ranges covering
      // EXTENDED_SEARCH_RADIUS_KM on users.locationGeohash (kept by
      // onProviderLocationIndexed), then the exact distance below. Until any
      // provider has a geohash (before runIndexBackfill), read them all as before.
      const providersQuery = firestore.collection("users").where("role", "==", "provider");
      const {latitude: reqLat, longitude: reqLng} = request.userLocation;
      let providerDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
      let indexUsable = true;
      try {
        const rangeSnaps = await Promise.all(geohashRanges(reqLat, reqLng, EXTENDED_SEARCH_RADIUS_KM).map(([start, end]) =>
          providersQuery.orderBy("locationGeohash").startAt(start).endAt(end).get()));
        providerDocs = [...new Map(rangeSnaps.flatMap((snap) => snap.docs).map((d) => [d.id, d])).values()];
        if (providerDocs.length === 0) {
          indexUsable = !(await providersQuery.where("locationGeohash", ">", "").limit(1).get()).empty;
        }
      } catch (err: any) {
        // E.g. the (role, locationGeohash) index still building after a deploy.
        logger.warn("⚠️ Geohash provider query failed; falling back to all providers:", err?.message || err);
        indexUsable = false;
      }
      if (providerDocs.length === 0) {
        if (!indexUsable) {
          logger.log("🔎 No provider has a locationGeohash yet; reading all providers");
          providerDocs = (await providersQuery.get()).docs;
        }
      }
      const providersSnapshot = {docs: providerDocs, size: providerDocs.length, empty: providerDocs.length === 0};

      logger.log(
        `👥 Provider query returned ${providersSnapshot.size} provider(s) near request ${requestId}`
      );

      if (providersSnapshot.empty) {
        logger.warn("⚠️ No users with role=='provider' found at all");
        await firestore.collection("serviceRequests").doc(requestId).update({
          notifiedProvidersCount: 0,
          notificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
          status: "no_providers_available",
          paymentStatus: "unpaid",
        });
        return;
      }

      const matchedProvidersList: Array<{
        providerId: string;
        provider: any;
        distance: number;
      }> = [];
      const skipReasons: Record<string, number> = {};
      const skip = (providerId: string, reason: string) => {
        skipReasons[reason] = (skipReasons[reason] || 0) + 1;
        logger.log(`⏭️ Provider ${providerId} skipped: ${reason}`);
      };

      // Pass 1: location opt-out and exact distance.
      const nearby: Array<{providerDoc: FirebaseFirestore.QueryDocumentSnapshot; distance: number}> = [];
      for (const providerDoc of providersSnapshot.docs) {
        const provider = providerDoc.data();
        const providerId = providerDoc.id;

        // Respect an explicit opt-out, but do NOT exclude providers that
        // simply never set the field.
        if (provider.locationEnabled === false) {
          skip(providerId, "locationEnabled === false");
          continue;
        }

        if (!provider.location?.latitude || !provider.location?.longitude) {
          skip(providerId, "missing provider.location lat/lng");
          continue;
        }

        const distance = distanceKm(reqLat, reqLng, provider.location.latitude, provider.location.longitude);

        // Filter out any provider beyond extended 15km maximum limit
        if (distance > EXTENDED_SEARCH_RADIUS_KM) {
          skip(providerId, `too far (${distance.toFixed(1)}km > ${EXTENDED_SEARCH_RADIUS_KM}km)`);
          continue;
        }
        nearby.push({providerDoc, distance});
      }

      // Pass 2: their services docs in one read, then verification and service match.
      const servicesDocs = nearby.length ?
        await firestore.getAll(...nearby.map(({providerDoc}) => firestore.collection("services").doc(providerDoc.id))) :
        [];
      for (let i = 0; i < nearby.length; i++) {
        const {providerDoc, distance} = nearby[i];
        const provider = providerDoc.data();
        const providerId = providerDoc.id;
        const providerServicesDoc = servicesDocs[i];
        if (!providerServicesDoc.exists) {
          skip(providerId, "no services/{providerId} document");
          continue;
        }

        const providerServicesData = providerServicesDoc.data();
        // Verification is strict: provider must be verified
        if (!providerServicesData?.verified) {
          skip(
            providerId,
            `services not verified (verified=${providerServicesData?.verified})`
          );
          continue;
        }

        const verifiedServices = providerServicesData.verifiedServices || [];
        if (!verifiedServices.length) {
          skip(providerId, "verifiedServices empty");
          continue;
        }

        // Must offer the ordered service
        const offersService = request.services.some((s: any) =>
          checkServiceMatch(s, verifiedServices)
        );
        if (!offersService) {
          skip(providerId, "no matching service (checkServiceMatch=false)");
          continue;
        }

        matchedProvidersList.push({
          providerId,
          provider,
          distance: Math.round(distance * 10) / 10,
        });
      }

      // Sort matching providers by proximity
      matchedProvidersList.sort((a, b) => a.distance - b.distance);

      // Progressive 10km -> 15km check:
      // Try 10km first; if none found, automatically expand to 15km
      const within10km = matchedProvidersList.filter((p) => p.distance <= INITIAL_SEARCH_RADIUS_KM);
      const within15km = matchedProvidersList.filter((p) => p.distance <= EXTENDED_SEARCH_RADIUS_KM);

      let selectedProviders = within10km;
      let activeRadius = INITIAL_SEARCH_RADIUS_KM;
      let isAutoExpanded = false;

      if (within10km.length > 0) {
        selectedProviders = within10km;
        activeRadius = INITIAL_SEARCH_RADIUS_KM;
        isAutoExpanded = false;
        logger.log(`🎯 Found ${within10km.length} provider(s) within ${INITIAL_SEARCH_RADIUS_KM}km`);
      } else if (within15km.length > 0) {
        selectedProviders = within15km;
        activeRadius = EXTENDED_SEARCH_RADIUS_KM;
        isAutoExpanded = true;
        logger.log(`📡 No provider within ${INITIAL_SEARCH_RADIUS_KM}km. Automatically extending to ${EXTENDED_SEARCH_RADIUS_KM}km (${within15km.length} found)`);
      } else {
        logger.warn(`⚠️ No verified matching providers found within ${EXTENDED_SEARCH_RADIUS_KM}km`);
      }

      const notifications: Promise<any>[] = [];
      const providerRequests: Promise<any>[] = [];
      let notifiedCount = 0;

      for (const item of selectedProviders) {
        const {providerId, provider, distance} = item;

        const incomingRequest = {
          requestId,
          providerId,
          userId: request.userId,
          userName: request.userName,
          userPhone: request.userPhone,
          userEmail: request.userEmail || "",
          userProfileImage: request.userProfileImage || "",
          services: request.services,
          totalAmount: request.totalAmount,
          distance,
          userLocation: request.userLocation,
          userAddress: request.userAddress || "",
          preferredDate: request.preferredDate,
          preferredTime: request.preferredTime,
          additionalNotes: request.additionalNotes || "",
          status: "pending",
          paymentStatus: "unpaid",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          expiresAt: admin.firestore.Timestamp.fromDate(new Date(Date.now() + 60 * 1000)),
        };

        providerRequests.push(
          firestore
            .collection("users")
            .doc(providerId)
            .collection("incomingBookings")
            .doc(requestId)
            .set(incomingRequest)
        );

        if (provider.notificationsEnabled !== false) {
          const serviceName = request.services[0]?.subServiceName || "a service";
          notifications.push(
            sendInAppNotificationAndPush(
              providerId,
              {
                title: "🔔 New Service Request!",
                body: `${request.userName} needs ${serviceName} - ₦${request.totalAmount.toLocaleString()} (${distance}km away)`,
                category: "order",
                type: "service_request",
                link: "/dashboard",
                data: {
                  requestId,
                  type: "service_request",
                  userId: request.userId,
                  userName: request.userName,
                  totalAmount: request.totalAmount.toString(),
                  distance: distance.toFixed(1),
                  serviceName,
                  click_action: "OPEN_REQUEST_DETAILS",
                },
                channelId: "service_requests",
              }
            ).then(() => notifiedCount++)
          );
        }
      }

      await Promise.all([...notifications, ...providerRequests]);

      logger.log(
        `📊 Request ${requestId} summary: ${providersSnapshot.size} scanned, ` +
                `${selectedProviders.length} selected (${activeRadius}km radius), ${notifiedCount} push-notified. ` +
                `Skips: ${JSON.stringify(skipReasons)}`
      );

      await firestore.collection("serviceRequests").doc(requestId).update({
        searchRadius: activeRadius,
        searchExpanded: isAutoExpanded,
        ...(isAutoExpanded ? {expandedAt: admin.firestore.FieldValue.serverTimestamp()} : {}),
        notifiedProvidersCount: selectedProviders.length,
        notificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
        status: selectedProviders.length > 0 ? "pending" : "no_providers_available",
        paymentStatus: "unpaid",
      });
    } catch (error) {
      logger.error("❌ notifyNearbyProviders error:", error);
      await firestore.collection("serviceRequests").doc(requestId).update({
        status: "error",
        errorMessage: error instanceof Error ? error.message : "Unknown error",
        errorAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      throw error;
    }
  }
);

// =============================================================================
// FUNCTION 2: Notify user when provider accepts request
// =============================================================================
export const notifyUserOnAcceptance = onDocumentUpdated(
  {document: "users/{providerId}/incomingBookings/{requestId}", region: "us-central1", secrets: ["EMAIL_PASSWORD"]},
  async (event) => {
    const beforeData = event.data?.before.data();
    const afterData = event.data?.after.data();
    if (!beforeData || !afterData) return;

    const {providerId, requestId} = event.params;
    if (beforeData.status !== "pending" || afterData.status !== "accepted") return;

    try {
      const [providerDoc, userDoc] = await Promise.all([
        firestore.collection("users").doc(providerId).get(),
        firestore.collection("users").doc(afterData.userId).get(),
      ]);

      const providerData = providerDoc.data();
      const userData = userDoc.data();
      if (!providerData || !userData) return;

      const providerName = `${providerData.firstName} ${providerData.lastName}` || "A provider";

      await firestore.collection("serviceRequests").doc(requestId).update({
        status: "accepted",
        paymentStatus: "unpaid",
        acceptedBy: providerId,
        acceptedByName: providerName,
        acceptedByPhone: providerData.phoneNumber || providerData.phone || "",
        acceptedByEmail: providerData.email || "",
        acceptedByProfileImage: providerData.profileImage || "",
        acceptedByRating: providerData.rating || 0,
        // Record the matched provider's distance (km) once, server side, so the match page's
        // arrival time and the payment page's transport fee read one source, not two guesses.
        acceptedByDistance: afterData.distance || 0,
        acceptedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        // paymentReminderCount drives the reminder milestones (0 = none sent,
        // 1 = 10-min reminder sent, 2 = 20-min reminder sent). The legacy
        // paymentReminderSent boolean is kept one release for in-flight docs.
        paymentReminderCount: 0,
        paymentReminderSent: false,
        paymentReminderSentAt: null,
      });

      await sendInAppNotificationAndPush(afterData.userId, {
        title: "✅ Service Accepted!",
        body: `${providerName} accepted your request! Please complete payment to confirm your booking.`,
        category: "order",
        type: "request_accepted",
        link: `/services/payment-summary/${requestId}`,
        data: {requestId, providerId, providerName, type: "request_accepted", click_action: "OPEN_BOOKING_DETAILS"},
      }).catch((e) => logger.warn("User acceptance notification error:", e));

      // Also dispatch transactional email to customer (best-effort, won't abort if email not configured)
      if (userData.email) {
        try {
          const serviceTitle = Array.isArray(afterData.services) ?
            afterData.services.map((s: any) => s.subServiceName || s.serviceName).join(", ") :
            "Requested Service";
          await sendPendingPaymentEmail(
            userData.email,
            userData.firstName || userData.name || "Customer",
            requestId,
            providerName,
            serviceTitle,
            afterData.totalAmount || 0,
            afterData.preferredDate || "Scheduled Date",
            afterData.preferredTime || "Scheduled Time"
          );
        } catch (emailErr) {
          logger.warn("⚠️ notifyUserOnAcceptance: email send failed (non-fatal):", emailErr);
        }
      }

      const otherPendingSnapshot = await firestore
        .collectionGroup("incomingBookings")
        .where("requestId", "==", requestId)
        .where("status", "==", "pending")
        .get();

      const expirePromises = otherPendingSnapshot.docs
        .filter((doc) => doc.ref.parent.parent?.id !== providerId)
        .map((doc) =>
          doc.ref.update({
            status: "expired",
            expiredReason: "Another provider accepted this request",
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          })
        );

      await Promise.all(expirePromises);
    } catch (error) {
      logger.error("❌ notifyUserOnAcceptance error:", error);
      throw error;
    }
  }
);

// =============================================================================
// FUNCTION: Accept Service Booking (Atomic Provider Claim)
// Solves multi-provider acceptance race condition via Firestore Transaction.
// =============================================================================
export const acceptServiceBooking = onCall(
  {region: "us-central1", secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    try {
      if (!request.auth) throw new Error("You must be authenticated to accept a booking");
      const providerId = request.auth.uid;
      const {requestId} = request.data || {};
      // Paused for launch: refuse new service business even when called directly (AC-07).
      await requireFeature("services", "On-demand services aren't available yet.");
      if (!requestId) throw new Error("requestId is required");

      const requestRef = firestore.collection("serviceRequests").doc(requestId);
      const providerUserRef = firestore.collection("users").doc(providerId);
      const providerBookingRef = providerUserRef.collection("incomingBookings").doc(requestId);

      let providerData: any;
      let reqData: any;

      await firestore.runTransaction(async (tx) => {
        const reqSnap = await tx.get(requestRef);
        if (!reqSnap.exists) throw new Error("Booking request not found");
        reqData = reqSnap.data()!;

        if (reqData.status !== "pending") {
          throw new Error("This booking has already been accepted by another provider or is no longer available.");
        }

        const pSnap = await tx.get(providerUserRef);
        if (!pSnap.exists) throw new Error("Provider profile not found");
        providerData = pSnap.data()!;

        if (providerData.role !== "provider") {
          throw new Error("Only verified service providers can accept bookings");
        }

        let distance = 0;
        if (reqData.userLocation?.latitude && providerData.location?.latitude) {
          distance = calculateDistance(
            reqData.userLocation.latitude,
            reqData.userLocation.longitude,
            providerData.location.latitude,
            providerData.location.longitude
          );
        }

        const providerName = `${providerData.firstName || ""} ${providerData.lastName || ""}`.trim() || providerData.userName || "A provider";

        tx.update(requestRef, {
          status: "accepted",
          paymentStatus: "unpaid",
          acceptedBy: providerId,
          acceptedByName: providerName,
          acceptedByPhone: providerData.phoneNumber || providerData.phone || "",
          acceptedByEmail: providerData.email || "",
          acceptedByProfileImage: providerData.profileImage || "",
          acceptedByRating: providerData.rating || 0,
          acceptedByDistance: Math.round(distance * 10) / 10,
          acceptedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          paymentReminderCount: 0,
          paymentReminderSent: false,
          paymentReminderSentAt: null,
        });

        tx.set(providerBookingRef, {
          status: "accepted",
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, {merge: true});
      });

      // Post-transaction: expire all competing pending requests
      const otherPending = await firestore
        .collectionGroup("incomingBookings")
        .where("requestId", "==", requestId)
        .where("status", "==", "pending")
        .get();

      const expirePromises = otherPending.docs
        .filter((d) => d.ref.parent.parent?.id !== providerId)
        .map((d) =>
          d.ref.update({
            status: "expired",
            expiredReason: "Another provider accepted this request",
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          })
        );
      await Promise.all(expirePromises);

      if (reqData?.userId) {
        const userDoc = await firestore.collection("users").doc(reqData.userId).get();
        const userData = userDoc.data();
        const providerName = `${providerData.firstName || ""} ${providerData.lastName || ""}`.trim() || "A provider";

        await sendInAppNotificationAndPush(reqData.userId, {
          title: "✅ Service Accepted!",
          body: `${providerName} accepted your request! Please complete payment to confirm your booking.`,
          category: "order",
          type: "request_accepted",
          link: `/services/payment-summary/${requestId}`,
          data: {requestId, providerId, type: "request_accepted", click_action: "OPEN_BOOKING_DETAILS"},
        }).catch((e) => logger.warn("acceptServiceBooking notification error:", e));

        if (userData?.email) {
          try {
            const serviceTitle = Array.isArray(reqData.services) ?
              reqData.services.map((s: any) => s.subServiceName || s.serviceName).join(", ") :
              "Requested Service";
            await sendPendingPaymentEmail(
              userData.email,
              userData.firstName || userData.name || "Customer",
              requestId,
              providerName,
              serviceTitle,
              reqData.totalAmount || 0,
              reqData.preferredDate || "Scheduled Date",
              reqData.preferredTime || "Scheduled Time"
            );
          } catch (emailErr) {
            logger.warn("⚠️ acceptServiceBooking: email send failed (non-fatal):", emailErr);
          }
        }
      }

      logger.log(`✅ acceptServiceBooking: request ${requestId} successfully accepted by provider ${providerId}`);
      return {success: true, requestId, status: "accepted"};
    } catch (error: any) {
      logger.error("❌ acceptServiceBooking error:", error);
      throw new Error(error.message || "Failed to accept booking");
    }
  }
);

/**
 * Helper to expand a service request search to 15km if no provider accepted within 10km.
 */
async function expandServiceRequestSearch(requestId: string, reqData: any): Promise<number> {
  const usersRef = firestore.collection("users");
  const providersSnapshot = await usersRef.where("role", "==", "provider").get();
  const notifications: Promise<any>[] = [];
  const providerRequests: Promise<any>[] = [];
  let notifiedCount = 0;

  for (const providerDoc of providersSnapshot.docs) {
    const provider = providerDoc.data();
    const providerId = providerDoc.id;

    if (provider.locationEnabled === false) continue;
    if (!provider.location?.latitude || !provider.location?.longitude) continue;

    const distance = calculateDistance(
      reqData.userLocation.latitude,
      reqData.userLocation.longitude,
      provider.location.latitude,
      provider.location.longitude
    );

    // Only search up to 15km
    if (distance > EXTENDED_SEARCH_RADIUS_KM) continue;

    // Check if provider was already sent this booking
    const existing = await firestore
      .collection("users")
      .doc(providerId)
      .collection("incomingBookings")
      .doc(requestId)
      .get();
    if (existing.exists) continue;

    const providerServicesDoc = await firestore.collection("services").doc(providerId).get();
    if (!providerServicesDoc.exists) continue;
    const providerServicesData = providerServicesDoc.data();
    if (!providerServicesData?.verified) continue;
    const verifiedServices = providerServicesData.verifiedServices || [];
    if (!verifiedServices.length) continue;

    const offersService = (reqData.services || []).some((s: any) =>
      checkServiceMatch(s, verifiedServices)
    );
    if (!offersService) continue;

    const incomingRequest = {
      requestId,
      providerId,
      userId: reqData.userId,
      userName: reqData.userName,
      userPhone: reqData.userPhone,
      userEmail: reqData.userEmail || "",
      userProfileImage: reqData.userProfileImage || "",
      services: reqData.services,
      totalAmount: reqData.totalAmount,
      distance: Math.round(distance * 10) / 10,
      userLocation: reqData.userLocation,
      userAddress: reqData.userAddress || "",
      preferredDate: reqData.preferredDate,
      preferredTime: reqData.preferredTime,
      additionalNotes: reqData.additionalNotes || "",
      status: "pending",
      paymentStatus: "unpaid",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      expiresAt: admin.firestore.Timestamp.fromDate(new Date(Date.now() + 60 * 1000)),
    };

    providerRequests.push(
      firestore
        .collection("users")
        .doc(providerId)
        .collection("incomingBookings")
        .doc(requestId)
        .set(incomingRequest)
    );

    if (provider.notificationsEnabled !== false) {
      const serviceName = reqData.services?.[0]?.subServiceName || "a service";
      notifications.push(
        sendInAppNotificationAndPush(
          providerId,
          {
            title: "🔔 New Service Request (Extended 15km Area)!",
            body: `${reqData.userName} needs ${serviceName} - ₦${reqData.totalAmount?.toLocaleString()} (${Math.round(distance * 10) / 10}km away)`,
            category: "order",
            type: "service_request",
            link: "/dashboard",
            data: {
              requestId,
              type: "service_request",
              userId: reqData.userId,
              userName: reqData.userName,
              totalAmount: String(reqData.totalAmount || 0),
              distance: distance.toFixed(1),
              serviceName,
              click_action: "OPEN_REQUEST_DETAILS",
            },
            channelId: "service_requests",
          }
        ).then(() => notifiedCount++)
      );
    }
  }

  await Promise.all([...notifications, ...providerRequests]);

  await firestore.collection("serviceRequests").doc(requestId).update({
    searchRadius: EXTENDED_SEARCH_RADIUS_KM,
    searchExpanded: true,
    expandedAt: admin.firestore.FieldValue.serverTimestamp(),
    notifiedProvidersCount: admin.firestore.FieldValue.increment(notifiedCount),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  return notifiedCount;
}

// =============================================================================
// FUNCTION 3: Auto-expire old incoming booking requests with progressive search
// =============================================================================
export const autoExpireRequests = onSchedule(
  {schedule: "every 1 minutes", region: "us-central1", timeZone: "Africa/Lagos"},
  async () => {
    try {
      const now = admin.firestore.Timestamp.now();

      // 1) Expire stale pending provider copies whose 60s window has passed.
      const expiredSnapshot = await firestore
        .collectionGroup("incomingBookings")
        .where("status", "==", "pending")
        .where("expiresAt", "<=", now)
        .get();

      const updates = expiredSnapshot.docs.map((doc) =>
        doc.ref.update({
          status: "expired",
          expiredReason: "Request timed out (no acceptance)",
          expiredAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        })
      );
      await Promise.all(updates);

      // 2) Sweep parent serviceRequests still "pending".
      // Progressive expansion: if pending at 10km without acceptance, extend to 15km!
      // If pending at 15km and unaccepted past window, mark "no_providers_available".
      const staleThreshold = admin.firestore.Timestamp.fromMillis(Date.now() - 45 * 1000);
      const stalePendingSnapshot = await firestore
        .collection("serviceRequests")
        .where("status", "==", "pending")
        .where("createdAt", "<=", staleThreshold)
        .get();

      for (const reqDoc of stalePendingSnapshot.docs) {
        const requestId = reqDoc.id;
        const data = reqDoc.data();

        // Already handled
        if (data.noProvidersNotificationSent === true) continue;

        // Check if any provider has accepted or confirmed
        const acceptedSnapshot = await firestore
          .collectionGroup("incomingBookings")
          .where("requestId", "==", requestId)
          .where("status", "in", ["accepted", "confirmed"])
          .limit(1)
          .get();
        if (!acceptedSnapshot.empty) continue;

        // Progressive 10km -> 15km radius expansion
        const currentRadius = data.searchRadius || INITIAL_SEARCH_RADIUS_KM;
        if (currentRadius <= INITIAL_SEARCH_RADIUS_KM && data.searchExpanded !== true) {
          logger.log(`📡 Request ${requestId} unaccepted at 10km. Expanding search to 15km...`);
          const newNotified = await expandServiceRequestSearch(requestId, data);
          if (newNotified > 0) {
            logger.log(`✅ Request ${requestId}: notified ${newNotified} additional provider(s) within 15km.`);
            continue; // Give newly notified providers in 15km radius time to accept
          }
          logger.log(`ℹ️ Request ${requestId}: no additional providers found within 15km.`);
        }

        // If at 15km (or no providers found in 15km) and still pending, expire request
        const pendingCopies = await firestore
          .collectionGroup("incomingBookings")
          .where("requestId", "==", requestId)
          .where("status", "==", "pending")
          .get();
        await Promise.all(
          pendingCopies.docs.map((d) =>
            d.ref.update({
              status: "expired",
              expiredReason: "No provider accepted within 15km in time",
              expiredAt: admin.firestore.FieldValue.serverTimestamp(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            })
          )
        );

        // Notify user with clear "No provider found" messaging
        await sendInAppNotificationAndPush(data.userId, {
          title: "⏰ No Provider Found",
          body: "No providers were found or accepted within 15 km of your location. Please try again shortly.",
          category: "order",
          type: "no_providers_available",
          link: "/services",
          data: {requestId, type: "no_providers_available", click_action: "OPEN_SERVICE_REQUEST"},
        }).catch((e) => logger.warn("autoExpireRequests notification error:", e));

        await reqDoc.ref.update({
          searchRadius: EXTENDED_SEARCH_RADIUS_KM,
          searchExpanded: true,
          status: "no_providers_available",
          noProvidersNotificationSent: true,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    } catch (error) {
      logger.error("❌ autoExpireRequests error:", error);
      throw error;
    }
  }
);

// =============================================================================
// FUNCTION 4: Notify user if no provider accepts within timeout
// =============================================================================
// Neutered: the no-provider timeout now lives in autoExpireRequests (the
// scheduled sweep), which fires reliably ~60s after createdAt. This trigger
// gated on time since notificationSentAt, but nothing updates the request again
// after it is stamped, so the gate was never satisfied and the branch never
// fired on its own. Kept as a no-op export (not deleted) so `firebase deploy`
// does not prompt to confirm a function deletion.
export const notifyUserNoProviders = onDocumentUpdated(
  {document: "serviceRequests/{requestId}", region: "us-central1"},
  async () => {
    return;
  }
);

// =============================================================================
// FUNCTION 5: Payment Timeout Enforcer
// =============================================================================
export const enforcePaymentTimeout = onSchedule(
  {schedule: TIMING.SCHEDULER_PAYMENT, region: "us-central1", timeZone: "Africa/Lagos", secrets: ["EMAIL_PASSWORD"]},
  async () => {
    const now = Date.now();

    // One query for everything past the first milestone: accepted + unpaid +
    // acceptedAt at least PAYMENT_REMINDER_1_AFTER_MS ago. Then branch per doc
    // by elapsed time and the reminder count so each milestone fires once.
    const firstMilestone = admin.firestore.Timestamp.fromMillis(now - TIMING.PAYMENT_REMINDER_1_AFTER_MS);
    const snapshot = await firestore
      .collection("serviceRequests")
      .where("status", "==", "accepted")
      .where("paymentStatus", "==", "unpaid")
      .where("acceptedAt", "<=", firstMilestone)
      .get();

    for (const doc of snapshot.docs) {
      const data = doc.data();
      const requestId = doc.id;

      const acceptedAtMs = data.acceptedAt?.toMillis?.();
      if (typeof acceptedAtMs !== "number") continue;
      const elapsed = now - acceptedAtMs;

      // Missing count reads as 0; a legacy paymentReminderSent === true counts
      // as 1 so in-flight docs are not re-reminded from zero.
      const count = typeof data.paymentReminderCount === "number" ?
        data.paymentReminderCount :
        (data.paymentReminderSent === true ? 1 : 0);

      // Cancel at the expiry milestone: release the provider, notify both sides.
      if (elapsed >= TIMING.PAYMENT_EXPIRY_AFTER_MS) {
        await doc.ref.update({
          status: "cancelled",
          paymentStatus: "unpaid",
          cancelledReason: "Payment not completed within time limit",
          cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        if (data.acceptedBy) {
          await firestore.collection("users").doc(data.acceptedBy)
            .collection("incomingBookings").doc(requestId)
            .update({
              status: "cancelled",
              paymentStatus: "unpaid",
              cancelledReason: "User did not complete payment",
              cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
        }

        await sendInAppNotificationAndPush(data.userId, {
          title: "❌ Booking Cancelled",
          body: "Your booking has been cancelled because payment was not completed in time.",
          category: "order",
          type: "booking_cancelled_no_payment",
          link: "/order",
          data: {requestId, type: "booking_cancelled_no_payment", click_action: "OPEN_HOME"},
        }).catch((e) => logger.warn("Cancellation user notification error:", e));

        if (data.acceptedBy) {
          await sendInAppNotificationAndPush(data.acceptedBy, {
            title: "❌ Booking Cancelled",
            body: "A booking has been cancelled because the customer did not complete payment.",
            category: "order",
            type: "booking_cancelled_no_payment",
            link: "/dashboard",
            data: {requestId, type: "booking_cancelled_no_payment", click_action: "OPEN_HOME"},
          }).catch((e) => logger.warn("Cancellation provider notification error:", e));
        }
        continue;
      }

      // Second reminder at ~20 min: only if not already sent (count < 2).
      if (elapsed >= TIMING.PAYMENT_REMINDER_2_AFTER_MS && count < 2) {
        await sendPaymentReminder(data.userId, requestId, TIMING.PAYMENT_REMINDER_2_TEXT);
        await doc.ref.update({
          paymentReminderCount: 2,
          paymentReminderSent: true,
          paymentReminderSentAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        continue;
      }

      // First reminder at ~10 min: only if none sent yet (count < 1).
      if (elapsed >= TIMING.PAYMENT_REMINDER_1_AFTER_MS && count < 1) {
        await sendPaymentReminder(data.userId, requestId, TIMING.PAYMENT_REMINDER_1_TEXT);
        await doc.ref.update({
          paymentReminderCount: 1,
          paymentReminderSent: true,
          paymentReminderSentAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        continue;
      }
    }
  }
);

/**
 * Send one payment reminder push and email to the user, telling them how
 * long they have left.
 * @param {string} userId The recipient user's ID.
 * @param {string} requestId The service request ID (linked in the payment URL).
 * @param {string} remainingText Human-readable time remaining (e.g. "2 minutes").
 * @return {Promise<void>} Resolves once the reminder has been dispatched.
 */
async function sendPaymentReminder(userId: string, requestId: string, remainingText: string): Promise<void> {
  const userDoc = await firestore.collection("users").doc(userId).get();
  const userData = userDoc.data();
  if (!userData) return;

  if (userData.fcmToken) {
    await sendPushNotification(
      userId, userData.fcmToken,
      "⏰ Payment Reminder",
      `Please complete payment — you have ${remainingText} remaining or it will be cancelled.`,
      {requestId, type: "payment_reminder", click_action: "OPEN_PAYMENT"}
    );
  }

  if (userData.email) {
    try {
      await sendPaymentReminderEmail(
        userData.email,
        userData.firstName || userData.name || "Customer",
        requestId,
        remainingText
      );
    } catch (emailErr) {
      logger.warn("⚠️ sendPaymentReminder: email send failed (non-fatal):", emailErr);
    }
  }
}

// =============================================================================
// FUNCTION 6: Provider Service Reminder
// =============================================================================
export const sendProviderServiceReminder = onSchedule(
  {schedule: TIMING.SCHEDULER_REMINDER, region: "us-central1", timeZone: "Africa/Lagos"},
  async () => {
    const now = Date.now();

    const confirmedSnapshot = await firestore
      .collection("serviceRequests")
      .where("status", "==", "confirmed")
      .where("paymentStatus", "==", "paid")
      .where("providerReminderSent", "==", false)
      .get();

    for (const doc of confirmedSnapshot.docs) {
      const data = doc.data();
      const requestId = doc.id;

      const serviceDateTime = parseServiceDateTime(data.preferredDate, data.preferredTime);
      if (!serviceDateTime) continue;

      const msUntilService = serviceDateTime.getTime() - now;
      const inReminderWindow = msUntilService <= TIMING.PROVIDER_REMINDER_BEFORE_MS && msUntilService > 0;
      if (!inReminderWindow || !data.acceptedBy) continue;

      const providerDoc = await firestore.collection("users").doc(data.acceptedBy).get();
      const providerData = providerDoc.data();

      if (providerData?.fcmToken) {
        const serviceName = data.services?.[0]?.subServiceName || "your service";
        const timeLabel = data.preferredTime || "your scheduled time";

        await sendPushNotification(
          data.acceptedBy, providerData.fcmToken,
          "🔔 Upcoming Service Reminder",
          `You have a booking for ${serviceName} with ${data.userName} at ${timeLabel}. Get ready!`,
          {requestId, type: "provider_service_reminder", userName: data.userName || "", serviceName, serviceTime: timeLabel, click_action: "OPEN_BOOKING_DETAILS"}
        );
      }

      await doc.ref.update({
        providerReminderSent: true,
        providerReminderSentAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  }
);

// =============================================================================
// FUNCTION 7: Initialize Paystack Payment
// =============================================================================
// =============================================================================
// FUNCTION: Create a service request (creation moved off the client)
//
// Service requests used to be written straight from the client. They now go
// through this callable so ownership and the 10 PM curfew are enforced before
// the doc exists (Firestore rules deny client creates on serviceRequests). The
// onCreate trigger notifyNearbyProviders still fires on the Admin SDK write, so
// matching is unchanged.
// =============================================================================
export const createServiceRequest = onCall(
  {...HOT_OPTIONS, region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) throw new Error("You must be signed in to book a service.");
      // Paused for launch: refuse new service business even when called directly (AC-07).
      await requireFeature("services", "On-demand services aren't available yet.");

      const userId = request.auth.uid;
      const {
        userName, userEmail, userPhone, userProfileImage,
        userLocation, userAddress,
        cartIds, services, totalAmount,
        preferredDate, preferredTime,
        additionalNotes, promoCode,
        idempotency_key,
      } = request.data || {};

      // Check idempotency: if this is a duplicate offline sync call, return cached result
      const {isDuplicate, cachedResult} = await checkIdempotency(idempotency_key, request.data);
      if (isDuplicate) {
        logger.log(`[idempotency] Returning cached result for createServiceRequest: ${idempotency_key}`);
        return cachedResult;
      }

      // Minimal shape validation (matches the client's required fields).
      if (!Array.isArray(services) || services.length === 0) {
        throw new Error("No services selected.");
      }
      if (services.some((s: any) => !s?.serviceId || !s?.subcategoryId || !s?.subServiceId)) {
        throw new Error("Some services are missing information. Please re-add them to cart.");
      }
      if (!preferredDate || !preferredTime) throw new Error("Please choose a date and time.");
      if (
        !userLocation ||
                typeof userLocation.latitude !== "number" ||
                typeof userLocation.longitude !== "number"
      ) {
        throw new Error("A service location is required.");
      }
      if (!userPhone) throw new Error("A contact phone number is required.");

      // Curfew (authoritative): recompute the duration from the services and require the
      // work to finish by 22:00. Never trust the client's scheduled* echo fields.
      const durationMin = services.reduce(
        (sum: number, s: any) => sum + parseDurationToMinutes(s?.duration || ""),
        0,
      );
      const violation = curfewViolation(preferredDate, preferredTime, "finish-by", durationMin);
      if (violation) throw new Error(violation);

      const startMin = parseInt(preferredTime.split(":")[0], 10) * 60 +
                parseInt(preferredTime.split(":")[1], 10);

      const requestRef = firestore.collection("serviceRequests").doc();
      const requestId = requestRef.id;

      await requestRef.set({
        userId,
        userName: userName || "User",
        userPhone,
        userEmail: userEmail || "",
        userProfileImage: userProfileImage || "",
        userLocation: {
          latitude: userLocation.latitude,
          longitude: userLocation.longitude,
          address: userAddress || userLocation.address || "",
        },
        userAddress: userAddress || "",
        cartIds: Array.isArray(cartIds) ? cartIds : [],
        services,
        totalAmount: typeof totalAmount === "number" ? totalAmount : 0,
        preferredDate,
        preferredTime,
        scheduledDurationMinutes: durationMin,
        scheduledEndTime: minutesToTimeStr(startMin + durationMin),
        additionalNotes: additionalNotes || "",
        promoCode: promoCode || "",
        searchRadius: INITIAL_SEARCH_RADIUS_KM,
        searchExpanded: false,
        status: "pending",
        paymentStatus: "unpaid",
        noProvidersNotificationSent: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      await sendInAppNotificationAndPush(userId, {
        title: "🛎️ Service Request Submitted",
        body: `Your request for ${services[0]?.subServiceName || services[0]?.serviceName || "service"} has been submitted and is finding nearby providers.`,
        category: "order",
        type: "service_request_created",
        link: `/services/match-result/${requestId}`,
        data: {
          requestId,
          type: "service_request_created",
        },
      }).catch((e) => logger.warn("User service request notification error:", e));

      logger.log(`✅ Service request created: ${requestId} by user ${userId}`);
      const result = {success: true, requestId};
      await storeIdempotencyResult(idempotency_key, result);
      return result;
    } catch (error: any) {
      logger.error("❌ createServiceRequest error:", error);
      throw new Error(error.message || "Failed to create service request.");
    }
  }
);


/**
 * Settles an approved order on the ledger: escrow pays the provider (held 48
 * hours before it can be withdrawn), refunds any lateness fine to the client,
 * and books VAT and commission. Idempotent via the `escrowSettled` flag and a
 * deterministic journal id.
 * @param {string} orderId The order's document ID.
 * @param {any} orderData The order's current document data.
 * @param {string} [reason] Why settlement is happening (audit trail on the journal).
 * @return {Promise<Object>} The settlement outcome (success, payoutAmount, alreadySettled).
 */
async function settleOrderEscrow(
  orderId: string,
  orderData: any,
  reason = "service_completion"
): Promise<{ success: boolean; payoutAmount: number; alreadySettled?: boolean }> {
  if (!orderData || !orderData.providerId) {
    logger.warn(`⚠️ Cannot settle escrow for order ${orderId}: missing providerId`);
    return {success: false, payoutAmount: 0};
  }

  if (orderData.escrowSettled) {
    logger.log(`ℹ️ Escrow for order ${orderId} already settled.`);
    return {success: true, payoutAmount: orderData.payoutAmount || 0, alreadySettled: true};
  }

  const providerId = orderData.providerId;
  const clientId = orderData.userId || "";
  const totalAmount = Number(orderData.totalAmount) || 0;

  // Use full itemized services list if available, or fall back to single serviceObject
  const servicesList: any[] = Array.isArray(orderData.services) && orderData.services.length > 0 ?
    orderData.services :
    (orderData.service ? [orderData.service] : []);
  const servicesSubtotal = servicesList.reduce((acc: number, s: any) => acc + (Number(s?.price) || 0), 0);
  const pricing = orderData.pricing || {};
  const transportFee = Number(pricing.transportFee) || Number(orderData.transportFee) || 0;
  const vatAmount = Number(pricing.vatAmount) || Number(orderData.vat) || 0;

  // Fair Payout: Provider receives 85% of services subtotal + 100% of transport fee
  let payoutAmount = Number(pricing.providerTotalPayout);
  if (isNaN(payoutAmount) || payoutAmount <= 0) {
    if (servicesSubtotal > 0) {
      payoutAmount = Math.round(servicesSubtotal * 0.85) + transportFee;
    } else if (orderData.orderType === "consultation") {
      // 85% of the consultation fee plus transport; the VAT and platform fee stay with the platform.
      payoutAmount = consultationExpertPayout(orderData);
    } else {
      payoutAmount = Math.round(totalAmount * 0.95);
    }
  }

  // Incorporate service execution late fee policies:
  // If provider was late (arrived in 2-25 min window), 10% fine was deducted
  // If client arrived after 5-min grace, late waiting fee was accumulated
  const providerLateFine = Number(orderData.providerLateFineAmount) || 0;
  const clientLateFee = Number(orderData.clientLateFee) || 0;
  const finalPayoutAmount = Math.max(0, payoutAmount - providerLateFine + clientLateFee);
  const platformFee = Math.max(0, totalAmount - finalPayoutAmount - providerLateFine);
  const compensation = clientId ? providerLateFine : 0;

  const orderRef = firestore.collection("orders").doc(orderId);
  const journalId = `order:${orderId}:settle`;
  let settledNow = false;

  try {
    await firestore.runTransaction(async (t) => {
      settledNow = false;
      const freshOrder = await t.get(orderRef);
      if (!freshOrder.exists) throw new Error("Order not found");
      const fresh = freshOrder.data()!;
      if (fresh.escrowSettled) {
        logger.log(`ℹ️ Escrow for order ${orderId} already settled during transaction.`);
        return;
      }

      // Escrow → provider (held 48h) + client's lateness compensation + VAT + commission (the rest).
      const totalKobo = toKobo(totalAmount);
      const payoutKobo = toKobo(finalPayoutAmount);
      const compensationKobo = toKobo(compensation);
      const vatKobo = Math.min(toKobo(vatAmount), Math.max(0, totalKobo - payoutKobo - compensationKobo));
      const builder = new EntryBuilder()
        .debit(escrowAccountFor(fresh), totalKobo)
        .credit(providerPendingAccount(providerId), payoutKobo)
        .credit(PLATFORM_ACCOUNTS.vatPayable.accountId, vatKobo)
        .credit(PLATFORM_ACCOUNTS.commissionRevenue.accountId, totalKobo - payoutKobo - compensationKobo - vatKobo);
      if (compensationKobo > 0) builder.credit(userWalletAccount(clientId), compensationKobo);

      const wallets: WalletLeg[] = [];
      if (payoutKobo > 0) {
        wallets.push({
          uid: providerId,
          counters: {heldEarnings: finalPayoutAmount, totalEarnings: finalPayoutAmount},
          record: {
            type: "service_payout",
            title: `Payout for ${orderData.service?.subServiceName || orderData.service?.serviceName || orderData.consultationName || "Order"}`,
            description: (providerLateFine > 0 ?
              `Base payout adjusted: 10% late arrival fine (-₦${providerLateFine.toLocaleString("en-NG")}) deducted.` :
              "Standard service payout.") + " Held for 48 hours, then available to withdraw.",
            orderId,
            amount: finalPayoutAmount,
            direction: "credit",
            grossAmount: totalAmount,
            platformFee,
            reason,
          },
        });
      }
      if (compensationKobo > 0) {
        wallets.push({
          uid: clientId,
          balanceDelta: compensation,
          counters: {totalRefunded: compensation},
          record: {
            type: "provider_lateness_refund",
            title: "Provider Lateness Compensation",
            description: `10% fine (₦${providerLateFine.toLocaleString("en-NG")}) refunded to you because the provider arrived late.`,
            orderId,
            grossAmount: totalAmount,
          },
        });
      }

      if (totalKobo > 0) {
        await moveMoney(firestore, t, {
          journalId,
          type: "order_settlement",
          description: `Order ${orderId} settled (${reason})`,
          entries: builder.entries,
          actor: {type: "system", id: reason},
          refs: {orderId, providerId},
          wallets,
        });
        if (payoutKobo > 0) {
          recordEarningsHold(firestore, t, {
            journalId,
            providerId,
            amountNaira: finalPayoutAmount,
            orderId,
            description: `Payout for order #${orderId.slice(-6)}`,
          });
        }
      }

      t.update(orderRef, {
        escrowSettled: true,
        escrowSettledAt: admin.firestore.FieldValue.serverTimestamp(),
        payoutAmount: finalPayoutAmount,
        providerLateFineRefunded: providerLateFine > 0,
        platformFee,
        settlementJournalId: journalId,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      settledNow = true;
    });

    if (!settledNow) return {success: true, payoutAmount: orderData.payoutAmount || 0, alreadySettled: true};

    logger.log(`💰 Escrow settled for order ${orderId}: ₦${finalPayoutAmount} held 48h for provider ${providerId}`);
    await sendInAppNotificationAndPush(providerId, {
      title: "💰 Payout on its way",
      body: `₦${finalPayoutAmount.toLocaleString("en-NG")} for order #${orderId.slice(-6)} is held for 48 hours, then you can withdraw it.`,
      category: "wallet",
      type: "wallet_payout",
      link: "/wallet",
      data: {orderId, amount: String(finalPayoutAmount), type: "wallet_payout", click_action: "OPEN_WALLET"},
    }).catch((e) => logger.warn("Escrow notification error:", e));

    if (compensation > 0) {
      await sendInAppNotificationAndPush(clientId, {
        title: "💰 Lateness Compensation Refund",
        body: `₦${providerLateFine.toLocaleString("en-NG")} (10% fine) has been credited to your wallet because the provider arrived late.`,
        category: "wallet",
        type: "order_refund",
        link: "/wallet",
        data: {orderId, amount: String(providerLateFine), type: "order_refund", click_action: "OPEN_WALLET"},
      }).catch(() => {});
    }

    return {success: true, payoutAmount: finalPayoutAmount};
  } catch (err: any) {
    logger.error(`❌ settleOrderEscrow failed for order ${orderId}:`, err);
    return {success: false, payoutAmount: 0};
  }
}


/**
 * Resolves a service order cancellation under late fee and cancellation policies:
 * 1. Provider no-show (> 30 min): 100% full refund to client, ₦0 to provider, strike on provider.
 * 2. Client no-show (> 25 min): client forfeits transport fee + late waiting fees (paid to provider); rest refunded to client.
 * 3. Client cancellation: if provider en route/arrived, client forfeits transport fee to provider.
 */
async function resolveServiceOrderCancellation(
  orderId: string,
  orderData: any,
  cancellationType: "cancelled_provider_no_show" | "cancelled_client_no_show" | "cancelled_by_client",
  reason: string
): Promise<{ success: boolean; clientRefund: number; providerPayout: number }> {
  const totalAmount = Number(orderData.totalAmount) || 0;
  const pricing = orderData.pricing || {};
  const transportFee = Number(pricing.transportFee) || Number(orderData.transportFee) || 0;

  let clientRefund = 0;
  let providerPayout = 0;

  if (cancellationType === "cancelled_provider_no_show") {
    // Services automatically cancelled if provider fails to arrive within 30 min of start time
    clientRefund = totalAmount;
    providerPayout = 0;
  } else if (cancellationType === "cancelled_client_no_show") {
    // Services marked as no-show if clients fail to arrive within 25 minutes.
    // Client forfeits transport and late fees to provider.
    const maxLateFee = CLIENT_MAX_BILLABLE_LATE_MINUTES * CLIENT_LATE_FEE_PER_MIN_NGN; // ₦2,000
    providerPayout = transportFee + maxLateFee;
    if (providerPayout > totalAmount) providerPayout = totalAmount;
    clientRefund = Math.max(0, totalAmount - providerPayout);
  } else if (cancellationType === "cancelled_by_client") {
    // If provider is already en route or arrived, client forfeits transport fee to provider
    const isEnRouteOrArrived = ["provider_en_route", "provider_arrived"].includes(orderData.orderStatus);
    if (isEnRouteOrArrived) {
      providerPayout = transportFee;
      clientRefund = Math.max(0, totalAmount - transportFee);
    } else {
      clientRefund = totalAmount;
      providerPayout = 0;
    }
  }

  const nowTs = admin.firestore.FieldValue.serverTimestamp();
  const orderRef = firestore.collection("orders").doc(orderId);
  const journalId = `order:${orderId}:cancel`;

  await firestore.runTransaction(async (tx) => {
    const freshOrder = await tx.get(orderRef);
    if (!freshOrder.exists) throw new Error("Order not found");
    const fresh = freshOrder.data()!;
    if (fresh.escrowSettled || fresh.escrowRefunded) {
      logger.log(`ℹ️ Order ${orderId} escrow already settled/refunded.`);
      return;
    }

    // Escrow → client refund + provider compensation (held 48h); the platform keeps any remainder.
    const totalKobo = toKobo(totalAmount);
    const refundKobo = toKobo(clientRefund);
    const payoutKobo = orderData.providerId ? toKobo(providerPayout) : 0;
    // VAT the customer paid stays owed on the part of the payment that wasn't refunded.
    const vatKobo = vatOnRetainedKobo(
      toKobo(Number(orderData.pricing?.vatAmount) || Number(orderData.vat) || 0),
      totalKobo, refundKobo, totalKobo - refundKobo - payoutKobo
    );
    const builder = new EntryBuilder()
      .debit(escrowAccountFor(fresh), totalKobo)
      .credit(PLATFORM_ACCOUNTS.vatPayable.accountId, vatKobo)
      .credit(PLATFORM_ACCOUNTS.commissionRevenue.accountId, totalKobo - refundKobo - payoutKobo - vatKobo);
    if (refundKobo > 0) builder.credit(userWalletAccount(orderData.userId), refundKobo);
    if (payoutKobo > 0) builder.credit(providerPendingAccount(orderData.providerId), payoutKobo);

    const wallets: WalletLeg[] = [];
    if (refundKobo > 0) {
      wallets.push({
        uid: orderData.userId,
        balanceDelta: clientRefund,
        counters: {totalRefunded: clientRefund},
        record: {
          type: "service_refund",
          title: `Refund: ${orderData.service?.subServiceName || orderData.service?.serviceName || "Service"}`,
          description: reason,
          orderId,
          grossAmount: totalAmount,
          reason,
        },
      });
    }
    if (payoutKobo > 0) {
      wallets.push({
        uid: orderData.providerId,
        counters: {heldEarnings: providerPayout, totalEarnings: providerPayout},
        record: {
          type: "service_payout",
          title: "Payout: Transport & Waiting Fee",
          description: `${reason} Held for 48 hours, then available to withdraw.`,
          orderId,
          amount: providerPayout,
          direction: "credit",
          grossAmount: totalAmount,
          reason,
        },
      });
    }

    if (totalKobo > 0) {
      await moveMoney(firestore, tx, {
        journalId,
        type: "order_cancellation",
        description: `Order ${orderId} cancelled (${cancellationType})`,
        entries: builder.entries,
        actor: {type: "system", id: cancellationType},
        refs: {orderId},
        wallets,
      });
      if (payoutKobo > 0) {
        recordEarningsHold(firestore, tx, {
          journalId,
          providerId: orderData.providerId,
          amountNaira: providerPayout,
          orderId,
          description: `Compensation for order #${orderId.slice(-6)}`,
        });
      }
    }

    // 3. Update order document
    tx.update(orderRef, {
      orderStatus: cancellationType,
      status: cancellationType,
      cancellationReason: reason,
      cancelledAt: nowTs,
      payoutAmount: providerPayout,
      refundAmount: clientRefund,
      escrowSettled: providerPayout > 0,
      escrowRefunded: clientRefund > 0,
      escrowSettledAt: providerPayout > 0 ? nowTs : null,
      escrowRefundedAt: clientRefund > 0 ? nowTs : null,
      settlementJournalId: journalId,
      updatedAt: nowTs,
      [`statusHistory.${cancellationType}`]: nowTs,
    });
  });


  // 4. Strike provider if provider no-show
  if (cancellationType === "cancelled_provider_no_show" && orderData.providerId) {
    await firestore.collection("users").doc(orderData.providerId).update({
      noShowCount: admin.firestore.FieldValue.increment(1),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }).catch((e) => logger.warn("Provider strike update error:", e));
  }

  // 5. Notifications
  if (clientRefund > 0) {
    await sendInAppNotificationAndPush(orderData.userId, {
      title: "💰 Refund Credited",
      body: `₦${clientRefund.toLocaleString("en-NG")} has been refunded to your wallet for order #${orderId.slice(-6)}: ${reason}`,
      category: "wallet",
      type: "order_refund",
      link: "/wallet",
      data: {orderId, type: "order_refund", click_action: "OPEN_WALLET"},
    }).catch(() => {});
  }
  if (providerPayout > 0 && orderData.providerId) {
    await sendInAppNotificationAndPush(orderData.providerId, {
      title: "💰 Compensation Credited",
      body: `₦${providerPayout.toLocaleString("en-NG")} credited to your wallet for order #${orderId.slice(-6)}: ${reason}`,
      category: "wallet",
      type: "wallet_payout",
      link: "/wallet",
      data: {orderId, type: "wallet_payout", click_action: "OPEN_WALLET"},
    }).catch(() => {});
  }

  return {success: true, clientRefund, providerPayout};
}

// The only writer of orders.orderStatus. Orders are backend-write-only (see
// firestore.rules), so every gate below is the single enforced path.
export const updateOrderStatus = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

      const callerId = request.auth.uid;
      const {orderId, newStatus, disputeReason, providerCompletionPhotos, userApprovalPhotos, disputePhotos} = request.data;

      if (!orderId || !newStatus) throw new HttpsError("invalid-argument", "orderId and newStatus are required");

      const PROVIDER_STATUSES = [
        "provider_en_route",
        "provider_arrived",
        "service_started",
        "completed",
        "cancelled_client_no_show",
      ];
      const CLIENT_STATUSES = [
        "approved",
        "disputed",
        "cancelled_provider_no_show",
        "cancelled_by_client",
      ];
      const ALL_VALID = [...PROVIDER_STATUSES, ...CLIENT_STATUSES];

      if (!ALL_VALID.includes(newStatus)) {
        throw new HttpsError("invalid-argument", `Invalid status: ${newStatus}. Valid: ${ALL_VALID.join(", ")}`);
      }

      const orderDoc = await firestore.collection("orders").doc(orderId).get();
      if (!orderDoc.exists) throw new HttpsError("not-found", "Order not found");

      const orderData = orderDoc.data()!;
      const currentStatus = orderData.orderStatus;

      // Photo evidence: 'completed' (provider), 'approved' and 'disputed' (user) on service jobs.
      // A consultation has nothing to photograph and its page sends no photos, so this blocked every
      // client approval and dispute (BUG-043); a consultation dispute must say what went wrong instead.
      const hasPhotos = (p: unknown) => Array.isArray(p) && p.length > 0;
      if (orderData.orderType === "consultation") {
        if (newStatus === "disputed" && !(typeof disputeReason === "string" && disputeReason.trim().length >= 5)) {
          throw new HttpsError("invalid-argument", "Please tell us what went wrong with the consultation.");
        }
      } else {
        if (newStatus === "completed" && !hasPhotos(providerCompletionPhotos)) {
          throw new HttpsError("invalid-argument", "Photos required for this operation.");
        }
        if (newStatus === "approved" && !hasPhotos(userApprovalPhotos)) {
          throw new HttpsError("invalid-argument", "Photos required for this operation.");
        }
        if (newStatus === "disputed" && !hasPhotos(disputePhotos)) {
          throw new HttpsError("invalid-argument", "Photos required when reporting a service problem.");
        }
      }

      // Authorization by acting party
      if (PROVIDER_STATUSES.includes(newStatus) && orderData.providerId !== callerId) {
        throw new HttpsError("permission-denied", "Unauthorized: only the assigned provider can update this order");
      }
      if (CLIENT_STATUSES.includes(newStatus) && orderData.userId !== callerId) {
        throw new HttpsError("permission-denied", "Unauthorized: only the client can approve, dispute, or cancel this order");
      }

      // Status transitions state machine
      const VALID_TRANSITIONS: Record<string, string[]> = {
        confirmed: ["provider_en_route", "cancelled_by_client", "cancelled_provider_no_show"],
        provider_en_route: ["provider_arrived", "service_started", "cancelled_by_client", "cancelled_provider_no_show"],
        provider_arrived: ["service_started", "cancelled_client_no_show", "cancelled_provider_no_show", "cancelled_by_client"],
        service_started: ["completed"],
        completed: ["approved", "disputed"],
      };
      const allowedNext = VALID_TRANSITIONS[currentStatus] || [];
      if (!allowedNext.includes(newStatus)) {
        throw new HttpsError(
          "failed-precondition",
          `Invalid transition: ${currentStatus} → ${newStatus}`
        );
      }

      // Handle cancellation paths directly
      if (newStatus === "cancelled_provider_no_show") {
        const reason = typeof disputeReason === "string" && disputeReason.trim() ?
          disputeReason.trim() :
          "Provider failed to arrive within 30 minutes of scheduled start time.";
        await resolveServiceOrderCancellation(orderId, orderData, "cancelled_provider_no_show", reason);
        return {success: true, orderId, newStatus};
      }

      if (newStatus === "cancelled_client_no_show") {
        const reason = typeof disputeReason === "string" && disputeReason.trim() ?
          disputeReason.trim() :
          "Client failed to arrive within 25 minutes of provider arrival.";
        await resolveServiceOrderCancellation(orderId, orderData, "cancelled_client_no_show", reason);
        return {success: true, orderId, newStatus};
      }

      if (newStatus === "cancelled_by_client") {
        const reason = typeof disputeReason === "string" && disputeReason.trim() ?
          disputeReason.trim() :
          "Booking cancelled by customer before service start.";
        await resolveServiceOrderCancellation(orderId, orderData, "cancelled_by_client", reason);
        return {success: true, orderId, newStatus};
      }

      const updatePayload: Record<string, any> = {
        orderStatus: newStatus,
        [`statusHistory.${newStatus}`]: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      // Add photo evidence arrays if provided
      if (newStatus === "completed" && providerCompletionPhotos && Array.isArray(providerCompletionPhotos)) {
        updatePayload.providerCompletionPhotos = providerCompletionPhotos;
      }
      if (newStatus === "approved" && userApprovalPhotos && Array.isArray(userApprovalPhotos)) {
        updatePayload.userApprovalPhotos = userApprovalPhotos;
      }
      if (newStatus === "disputed" && disputePhotos && Array.isArray(disputePhotos)) {
        updatePayload.disputePhotos = disputePhotos;
      }

      const dueMs = orderData.dueDate?.toMillis?.();
      const servicesSubtotal = Number(orderData.pricing?.servicesSubtotal) || Number(orderData.totalAmount) || 0;

      // 1. PROVIDER ARRIVED:
      // Providers receive a 2-minute free waiting time before late fees apply.
      // Providers arriving within the 25-minute late window incur a 10% fine deducted from their fee.
      // Services are automatically cancelled if providers fail to arrive within 30 minutes of start time.
      if (newStatus === "provider_arrived") {
        let providerIsLate = false;
        let providerLateMinutes = 0;
        let providerLateFineAmount = 0;

        if (typeof dueMs === "number") {
          const latencyMs = Date.now() - dueMs;
          if (latencyMs > PROVIDER_AUTO_CANCEL_MS) {
            // Over 30 minutes late: automatically cancelled
            await resolveServiceOrderCancellation(
              orderId,
              orderData,
              "cancelled_provider_no_show",
              "Provider failed to arrive within 30 minutes of scheduled start time."
            );
            return {success: true, orderId, newStatus: "cancelled_provider_no_show"};
          } else if (latencyMs > PROVIDER_FREE_WAITING_TIME_MS) {
            // Arriving after 2-minute free waiting time (up to 25/30 min window): 10% fine deducted from fee
            providerIsLate = true;
            providerLateMinutes = Math.floor(latencyMs / 60000);
            if (latencyMs <= PROVIDER_LATE_WINDOW_MS || latencyMs < PROVIDER_AUTO_CANCEL_MS) {
              providerLateFineAmount = Math.round(servicesSubtotal * PROVIDER_LATE_FINE_PERCENTAGE);
            }
          }
        }

        updatePayload.providerArrivedAt = admin.firestore.FieldValue.serverTimestamp();
        updatePayload.providerLate = providerIsLate;
        updatePayload.providerLateMinutes = providerLateMinutes;
        updatePayload.providerLateFineApplied = providerLateFineAmount > 0;
        updatePayload.providerLateFineAmount = providerLateFineAmount;
      }

      // 2. SERVICE STARTED:
      // Verify Doorstep OTP & evaluate client arrival lateness
      // Clients receive a 5-minute free grace period.
      // Late fees apply after 5 minutes up to 25 minutes.
      // Over 25 min late without communication: forfeit transport and late fees.
      let startOtpWasVerified = false;
      if (newStatus === "service_started") {
        if (typeof dueMs === "number" && Date.now() < dueMs - SERVICE_START_GRACE_MS) {
          throw new HttpsError("failed-precondition", "Too early: this service cannot be started before its scheduled time.");
        }

        // Verify Doorstep Start-OTP
        const secretRef = firestore.collection("orderSecrets").doc(orderId);
        const secretDoc = await secretRef.get();
        if (secretDoc.exists) {
          const secretData = secretDoc.data()!;
          const attempts = Number(secretData.startOtpAttempts) || 0;
          const expiresMs = secretData.startOtpExpiresAt?.toMillis?.();

          if (attempts >= START_OTP_MAX_ATTEMPTS) {
            throw new HttpsError("resource-exhausted", "Too many incorrect attempts. Please contact support to restart doorstep verification.");
          }
          if (typeof expiresMs === "number" && Date.now() > expiresMs) {
            throw new HttpsError("failed-precondition", "The start code has expired. Please contact support to restart doorstep verification.");
          }

          const providedOtp = String(request.data.startOtp || "").trim();
          if (!providedOtp || providedOtp !== String(secretData.startOtp).trim()) {
            await secretRef.update({startOtpAttempts: admin.firestore.FieldValue.increment(1)});
            throw new HttpsError("invalid-argument", "Invalid Start Code: Please ask the customer for the 6-digit start code displayed on their screen.");
          }

          await secretRef.delete();
          startOtpWasVerified = true;
        }

        // Calculate client lateness relative to provider arrival
        const arrivalMs = orderData.providerArrivedAt?.toMillis?.();
        if (typeof arrivalMs === "number") {
          const clientWaitMs = Date.now() - arrivalMs;
          if (clientWaitMs <= CLIENT_FREE_GRACE_PERIOD_MS) {
            // Within 5-minute free grace period
            updatePayload.clientLate = false;
            updatePayload.clientLateMinutes = 0;
            updatePayload.clientLateFee = 0;
          } else if (clientWaitMs <= CLIENT_NO_SHOW_THRESHOLD_MS) {
            // Arrived after 5-min grace: late fees apply
            const billableMinutes = Math.min(
              CLIENT_MAX_BILLABLE_LATE_MINUTES,
              Math.floor((clientWaitMs - CLIENT_FREE_GRACE_PERIOD_MS) / 60000)
            );
            updatePayload.clientLate = true;
            updatePayload.clientLateMinutes = billableMinutes;
            updatePayload.clientLateFee = billableMinutes * CLIENT_LATE_FEE_PER_MIN_NGN;
          } else {
            // Arriving over 25 min late without communication forfeits transport and late fees
            updatePayload.clientLate = true;
            updatePayload.clientLateMinutes = CLIENT_MAX_BILLABLE_LATE_MINUTES;
            updatePayload.clientLateFee = CLIENT_MAX_BILLABLE_LATE_MINUTES * CLIENT_LATE_FEE_PER_MIN_NGN;
          }
        }

        // If provider arrived directly without calling provider_arrived first, check provider lateness
        if (!orderData.providerArrivedAt && typeof dueMs === "number") {
          const latencyMs = Date.now() - dueMs;
          if (latencyMs > PROVIDER_FREE_WAITING_TIME_MS) {
            updatePayload.providerLate = true;
            updatePayload.providerLateMinutes = Math.floor(latencyMs / 60000);
            updatePayload.providerLateFineApplied = true;
            updatePayload.providerLateFineAmount = Math.round(servicesSubtotal * PROVIDER_LATE_FINE_PERCENTAGE);
          }
        }
      }

      if (newStatus === "service_started" && startOtpWasVerified) {
        updatePayload.startOtpVerified = true;
        updatePayload.startOtpVerifiedAt = admin.firestore.FieldValue.serverTimestamp();
      }

      if (newStatus === "disputed") {
        updatePayload.disputeReason = (typeof disputeReason === "string" && disputeReason.trim()) ?
          disputeReason.trim() :
          "No reason provided";
        updatePayload.disputedAt = admin.firestore.FieldValue.serverTimestamp();
      }

      await firestore.collection("orders").doc(orderId).update(updatePayload);

      // Denormalized per-client dispute-rate counters
      if (newStatus === "completed" || newStatus === "disputed") {
        const statKey = newStatus === "completed" ? "completedOrders" : "disputesFiled";
        await firestore.collection("users").doc(orderData.userId).set(
          {disputeStats: {[statKey]: admin.firestore.FieldValue.increment(1)}},
          {merge: true}
        );
      }

      // If approved, settle escrow
      if (newStatus === "approved") {
        // Read fresh orderData with lateness adjustments
        const freshSnap = await firestore.collection("orders").doc(orderId).get();
        await settleOrderEscrow(orderId, freshSnap.data() || orderData, "user_approved");
      }

      // Messaging access control: if order becomes resolved, sync conversation doc
      if (isServiceResolved(newStatus)) {
        try {
          const convoSnap = await firestore
            .collection("conversations")
            .where("orderId", "==", orderId)
            .limit(1)
            .get();
          if (!convoSnap.empty) {
            await convoSnap.docs[0].ref.update({
              isResolved: true,
              resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          }
        } catch (e) {
          logger.warn(`⚠️ Failed to update conversation for resolved order ${orderId}:`, e);
        }
      }

      // Status notification matrix
      const statusMessages: Record<string, { title: string; body: string }> = {
        provider_en_route: {
          title: "🚗 Provider On The Way!",
          body: `${orderData.providerName} is heading to your location.`,
        },
        provider_arrived: {
          title: "📍 Provider Has Arrived!",
          body: `${orderData.providerName} is at your doorstep. Please share your 6-digit start code (5-min free grace period).`,
        },
        service_started: {
          title: "🔨 Service Started",
          body: `${orderData.providerName} has verified your start code and begun working.`,
        },
        completed: {
          title: "✅ Service Completed",
          body: `${orderData.providerName} has marked the service complete. Please inspect and approve.`,
        },
        approved: {
          title: "🎉 Order Approved!",
          body: `${orderData.userName} approved the service. Payment released!`,
        },
        disputed: {
          title: "⚠️ Problem Reported",
          body: `${orderData.userName} reported a problem with the service. Please review.`,
        },
      };

      const notifyUserId = PROVIDER_STATUSES.includes(newStatus) ?
        orderData.userId :
        orderData.providerId;

      if (statusMessages[newStatus]) {
        const notificationLink = notifyUserId === orderData.providerId ?
          `/bookings/services/${orderId}` :
          `/order/${orderId}`;
        await sendInAppNotificationAndPush(notifyUserId, {
          title: statusMessages[newStatus].title,
          body: statusMessages[newStatus].body,
          category: "order",
          type: "order_status_update",
          link: notificationLink,
          data: {orderId, type: "order_status_update", newStatus, click_action: "OPEN_ORDER_DETAILS"},
        });
      }

      if (newStatus === "disputed") {
        await sendInAppNotificationAndPush(ALERT_RECIPIENT_UID, {
          title: "⚠️ Order Disputed",
          body: `Order ${orderId} was disputed by ${orderData.userName}.`,
          category: "order",
          type: "order_disputed",
          link: `/admin/orders/${orderId}`,
          data: {orderId, type: "order_disputed", click_action: "OPEN_ORDER_DETAILS"},
        });
      }

      logger.log(`✅ Order ${orderId} → ${newStatus} by ${callerId}`);
      return {success: true, orderId, newStatus};
    } catch (error: any) {
      logger.error("❌ updateOrderStatus error:", error);
      if (error instanceof HttpsError) {
        throw error;
      }
      throw new HttpsError("internal", error.message || "Failed to update order status");
    }
  }
);


/**
 * Mark a consultation's entry on the expert's calendar cancelled, so the double-booking check
 * (which skips cancelled entries) lets that hour be booked again. Safe to call more than once.
 * Before BUG-055 only cancelPaidConsultation did this: en-route cancellations and no-show refunds
 * kept the hour blocked.
 * @param {string} expertId The expert.
 * @param {string} orderId The consultation order.
 */
async function freeExpertSlot(expertId: string, orderId: string): Promise<void> {
  const privRef = expertPrivateRef(expertId, firestore);
  await firestore.runTransaction(async (t) => {
    const priv = await t.get(privRef);
    const list: any[] = priv.data()?.upcomingConsultations || [];
    if (!list.some((c) => c?.bookingId === orderId && c?.status !== "cancelled")) return;
    t.update(privRef, {
      upcomingConsultations: list.map((c) => c?.bookingId === orderId ? {...c, status: "cancelled"} : c),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }).catch((e) => logger.warn("Freeing the expert's slot failed:", e));
}

/**
 * Automatically resolves a consultation order's escrow settlement, refund, or penalty
 * based on forensic attendance facts recorded in consultationSessions/{orderId}.
 */
async function processConsultationAutoResolution(
  orderRef: admin.firestore.DocumentReference,
  orderData: any,
  options: {
    orderStatus: string;
    subStatus: string;
    clientRefund: number;
    providerPayout: number;
    platformFee: number;
    reason: string;
    note: string;
    strikeProvider?: boolean;
    /** Where the client's refund goes: their wallet (default) or back to the card they paid with. */
    refundTo?: "wallet" | "card";
  }
): Promise<void> {
  const toCard = options.refundTo === "card" && options.clientRefund > 0;
  const orderId = orderRef.id;
  const nowTs = admin.firestore.FieldValue.serverTimestamp();

  const providerId = orderData.expertId || orderData.providerId;
  const userId = orderData.userId;

  const sessionRef = firestore.collection("consultationSessions").doc(orderId);
  const journalId = `order:${orderId}:resolve`;

  await firestore.runTransaction(async (tx) => {
    const freshOrderSnap = await tx.get(orderRef);
    if (!freshOrderSnap.exists) throw new Error("Order not found");
    const freshOrder = freshOrderSnap.data()!;
    if (freshOrder.escrowSettled || freshOrder.escrowRefunded || freshOrder.orderStatus === "refunded") {
      logger.log(`ℹ️ Consultation order ${orderId} already settled/refunded.`);
      return;
    }

    // Escrow → client refund + expert payout (held 48h) + VAT on the part not
    // refunded + commission (the rest).
    const totalKobo = toKobo(orderData.totalAmount);
    const refundKobo = toKobo(options.clientRefund);
    const payoutKobo = providerId ? toKobo(options.providerPayout) : 0;
    const remainderKobo = totalKobo - refundKobo - payoutKobo;
    const vatKobo = vatOnRetainedKobo(toKobo(orderData.vat), totalKobo, refundKobo, remainderKobo);
    const builder = new EntryBuilder()
      .debit(escrowAccountFor(freshOrder), totalKobo)
      .credit(PLATFORM_ACCOUNTS.vatPayable.accountId, vatKobo)
      .credit(PLATFORM_ACCOUNTS.commissionRevenue.accountId, remainderKobo - vatKobo);
    // A card refund waits in "refunds in transit" until Paystack confirms (consultation-refunds.ts).
    if (refundKobo > 0) builder.credit(toCard ? PLATFORM_ACCOUNTS.refundsInTransit.accountId : userWalletAccount(userId), refundKobo);
    if (payoutKobo > 0) builder.credit(providerPendingAccount(providerId), payoutKobo);

    const wallets: WalletLeg[] = [];
    if (refundKobo > 0 && !toCard) {
      wallets.push({
        uid: userId,
        balanceDelta: options.clientRefund,
        counters: {totalRefunded: options.clientRefund},
        record: {
          type: "consultation_refund",
          title: `Refund: ${orderData.consultationName || "Consultation"}`,
          description: options.note,
          orderId,
          grossAmount: Number(orderData.totalAmount) || options.clientRefund,
          reason: options.reason,
        },
      });
    }
    if (payoutKobo > 0) {
      wallets.push({
        uid: providerId,
        counters: {heldEarnings: options.providerPayout, totalEarnings: options.providerPayout},
        record: {
          type: "service_payout",
          title: `Payout: ${orderData.consultationName || "Consultation"}`,
          description: `${options.note} Held for 48 hours, then available to withdraw.`,
          orderId,
          amount: options.providerPayout,
          direction: "credit",
          grossAmount: Number(orderData.totalAmount) || options.providerPayout,
          platformFee: options.platformFee,
          reason: options.reason,
        },
      });
    }

    if (totalKobo > 0) {
      await moveMoney(firestore, tx, {
        journalId,
        type: "consultation_resolution",
        description: `Consultation ${orderId} resolved (${options.reason})`,
        entries: builder.entries,
        actor: {type: "system", id: options.reason},
        refs: {orderId},
        wallets,
      });
      if (payoutKobo > 0) {
        recordEarningsHold(firestore, tx, {
          journalId,
          providerId,
          amountNaira: options.providerPayout,
          orderId,
          description: `Payout for consultation #${orderId.slice(-6)}`,
        });
      }
    }

    // 3. Update order document
    const orderUpdates: any = {
      orderStatus: options.orderStatus,
      status: options.orderStatus,
      subStatus: options.subStatus,
      escrowSettled: options.providerPayout > 0,
      escrowRefunded: options.clientRefund > 0,
      payoutAmount: options.providerPayout,
      refundAmount: options.clientRefund,
      platformFee: options.platformFee,
      resolutionNote: options.note,
      settlementJournalId: journalId,
      updatedAt: nowTs,
      [`statusHistory.${options.orderStatus}`]: nowTs,
    };
    if (options.clientRefund > 0) {
      orderUpdates.refundMethod = toCard ? "card" : "wallet_credit";
      orderUpdates.escrowRefundedAt = nowTs;
      if (toCard) orderUpdates.cardRefund = {status: "queued", amountKobo: refundKobo, attempts: 0};
    }
    if (options.providerPayout > 0) {
      orderUpdates.escrowSettledAt = nowTs;
    }

    tx.update(orderRef, orderUpdates);

    // 4. Update session log
    tx.set(
      sessionRef,
      {
        sessionState: options.orderStatus === "refunded" ? "cancelled" : "completed",
        subStatus: options.subStatus,
        resolvedAt: nowTs,
        settlementReason: options.reason,
        settlementNote: options.note,
        clientRefund: options.clientRefund,
        providerPayout: options.providerPayout,
        updatedAt: nowTs,
      },
      {merge: true}
    );
  });


  // A session that ended refunded didn't happen: give the expert the hour back (BUG-055).
  if (options.orderStatus === "refunded" && providerId) await freeExpertSlot(providerId, orderId);

  // 5. Strike provider if needed
  if (options.strikeProvider && providerId) {
    firestore.collection("users").doc(providerId).update({
      noShowCount: admin.firestore.FieldValue.increment(1),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }).catch((e) => logger.warn("Provider strike update error:", e));
  }

  // 6. In-app and push notifications
  if (options.clientRefund > 0 && userId) {
    const userDoc = await firestore.collection("users").doc(userId).get();
    const userToken = userDoc.data()?.fcmToken;
    if (userToken) {
      await sendPushNotificationFieldExpert(
        firestore, userId, userToken,
        "💰 Refund Credited",
        toCard ?
          `₦${options.clientRefund.toLocaleString("en-NG")} is being refunded to your card (usually 5-10 working days): ${options.note}` :
          `₦${options.clientRefund.toLocaleString("en-NG")} has been refunded to your wallet: ${options.note}`,
        {orderId, type: "consultation_refund", click_action: "OPEN_WALLET"}
      ).catch(() => {});
    }
    await firestore.collection("users").doc(userId).collection("notifications").add({
      title: "💰 Consultation Refund",
      message: toCard ?
        `₦${options.clientRefund.toLocaleString("en-NG")} is being refunded to your card (usually 5-10 working days): ${options.note}` :
        `₦${options.clientRefund.toLocaleString("en-NG")} was refunded to your wallet: ${options.note}`,
      read: false,
      createdAt: nowTs,
      type: "wallet",
    }).catch(() => {});
  }

  if (options.providerPayout > 0 && providerId) {
    const pDoc = await firestore.collection("users").doc(providerId).get();
    const pToken = pDoc.data()?.fcmToken;
    if (pToken) {
      await sendPushNotificationFieldExpert(
        firestore, providerId, pToken,
        "💰 Consultation Payout Released",
        `₦${options.providerPayout.toLocaleString("en-NG")} credited to your wallet for consultation #${orderId.slice(-6)}.`,
        {orderId, type: "consultation_payout", click_action: "OPEN_WALLET"}
      ).catch(() => {});
    }
    await firestore.collection("users").doc(providerId).collection("notifications").add({
      title: "💰 Consultation Payout",
      message: `₦${options.providerPayout.toLocaleString("en-NG")} credited to your wallet for consultation #${orderId.slice(-6)}.`,
      read: false,
      createdAt: nowTs,
      type: "wallet",
    }).catch(() => {});
  }
}

/**
 * Intelligent consultation attendance and settlement sweeper.
 * Inspects ended online consultations against real-time session audit logs:
 * - Mutual No-Show (neither joined) -> 100% refund to client, ₦0 to provider
 * - Provider No-Show (client waited, provider never joined) -> 100% refund to client, provider strike
 * - Client No-Show (provider waited 10+ min, client never joined) -> provider receives full net payout
 * - Hybrid late joiner (provider joined late, extension declined) -> pro-rata split
 * - Both attended -> marked completed for review/auto-approval
 */
async function autoCompleteEndedOnlineConsultations(): Promise<void> {
  const now = Date.now();
  const GRACE_PERIOD_MS = 10 * 60 * 1000; // 10 minutes past session end

  const statuses = ["confirmed", "service_started"];
  const ordersToProcess: admin.firestore.QueryDocumentSnapshot[] = [];

  for (const status of statuses) {
    const snap = await firestore
      .collection("orders")
      .where("orderStatus", "==", status)
      .get();
    ordersToProcess.push(...snap.docs);
  }

  for (const docSnap of ordersToProcess) {
    const data = docSnap.data();
    if (data.orderType !== "consultation" || data.sessionType !== "online") continue;
    if (data.escrowSettled || data.escrowRefunded) continue;

    const endsAtMs = data.sessionEndsAt?.toMillis?.();
    if (typeof endsAtMs !== "number" || now < endsAtMs + GRACE_PERIOD_MS) continue;

    const orderId = docSnap.id;
    const sessionSnap = await firestore.collection("consultationSessions").doc(orderId).get();
    const session = sessionSnap.data() || {};
    const totalAmount = Number(data.totalAmount) || 0;
    const pricing = data.pricing || {};
    let fullProviderPayout = Number(pricing.providerTotalPayout);
    if (isNaN(fullProviderPayout) || fullProviderPayout <= 0) {
      fullProviderPayout = consultationExpertPayout(data);
    }
    const fullPlatformFee = Math.max(0, totalAmount - fullProviderPayout);

    const clientAttended = Boolean(session.clientJoinedAt);
    const providerAttended = Boolean(session.providerJoinedAt);

    // CASE 1: Mutual No-Show (Neither party ever joined)
    if (!clientAttended && !providerAttended) {
      await processConsultationAutoResolution(docSnap.ref, data, {
        orderStatus: "refunded",
        subStatus: "unattended_mutual_no_show",
        clientRefund: totalAmount,
        providerPayout: 0,
        platformFee: 0,
        reason: "unattended_mutual_no_show",
        note: "Consultation ended with neither party joining. Full refund to client.",
      });
      continue;
    }

    // CASE 2: Provider No-Show (Client waited, Provider never joined)
    if (clientAttended && !providerAttended) {
      await processConsultationAutoResolution(docSnap.ref, data, {
        orderStatus: "refunded",
        subStatus: "provider_no_show",
        clientRefund: totalAmount,
        providerPayout: 0,
        platformFee: 0,
        reason: "provider_no_show",
        note: "Provider did not join the consultation. Full refund issued to client.",
        strikeProvider: true,
      });
      continue;
    }

    // CASE 3: Client No-Show (Provider waited, Client never joined)
    if (providerAttended && !clientAttended) {
      await processConsultationAutoResolution(docSnap.ref, data, {
        orderStatus: "completed",
        subStatus: "client_no_show",
        clientRefund: 0,
        providerPayout: fullProviderPayout,
        platformFee: fullPlatformFee,
        reason: "client_no_show_compensation",
        note: "Client did not attend consultation. Full earnings released to provider.",
      });
      continue;
    }

    // CASE 4: Both Attended
    // If provider was late (>= 15m) and extension was not accepted -> 25% refund to client, platform retains percentage fee, remaining 100% to provider
    if (session.providerJoinedLate && session.extensionAccepted === false) {
      const lateMin = Math.max(Number(session.providerLateMinutes) || 15, 15);
      const clientRefund = consultationLateRefund(data); // 25% of the session, not transport (BUG-056)
      const commRate = typeof pricing.platformCommissionRate === "number" && pricing.platformCommissionRate > 0
        ? pricing.platformCommissionRate
        : CONSULTATION_LATE_EXPERT_FEE_RATE;
      // The expert is paid for the 75% of the fee left after the refund, at the late rate, plus
      // transport. Never VAT: the platform keeps the rest and records the VAT on it in full.
      const providerPayout = consultationExpertPayout(data, 0.75, 1 - commRate);
      const platformFee = Math.max(0, totalAmount - clientRefund - providerPayout);

      await processConsultationAutoResolution(docSnap.ref, data, {
        orderStatus: "completed",
        subStatus: "provider_late_25_refund",
        clientRefund,
        providerPayout,
        platformFee,
        reason: "provider_late_25_refund",
        note: `Provider joined ${lateMin}m late (extension declined). 25% (₦${clientRefund.toLocaleString("en-NG")}) refunded to client; remaining net balance (₦${providerPayout.toLocaleString("en-NG")}) released to provider.`,
      });
      continue;
    }

    // Normal successful session completion
    await docSnap.ref.update({
      orderStatus: "completed",
      status: "completed",
      "statusHistory.completed": admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      autoCompleted: true,
    });
    logger.log(`✅ Online consultation ${orderId} marked completed after session.`);
  }
}

/**
 * Automatically resolves physical consultations abandoned by both parties.
 * If 2 hours have passed since the scheduled start time and neither party has
 * started the session or checked in, refund 100% of escrow back to client.
 */
async function autoResolveAbandonedPhysicalConsultations(): Promise<void> {
  const now = Date.now();
  const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

  const statuses = ["confirmed", "provider_en_route"];
  for (const status of statuses) {
    const snap = await firestore
      .collection("orders")
      .where("orderStatus", "==", status)
      .where("orderType", "==", "consultation")
      .where("sessionType", "==", "physical")
      .get();

    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      if (data.escrowSettled || data.escrowRefunded || data.startOtpVerified) continue;
      const startInstant = toWatInstant(data.preferredDate || "", data.preferredTime || "");
      if (!startInstant) continue;
      if (now < startInstant.getTime() + TWO_HOURS_MS) continue;

      const totalAmount = Number(data.totalAmount) || 0;
      await processConsultationAutoResolution(docSnap.ref, data, {
        orderStatus: "refunded",
        subStatus: "mutual_abandonment",
        clientRefund: totalAmount,
        providerPayout: 0,
        platformFee: 0,
        reason: "mutual_abandonment",
        note: "Physical consultation was not started within 2 hours of scheduled time. Escrow fully refunded to client.",
      });
      logger.log(`✅ Abandoned physical consultation ${docSnap.id} auto-refunded to client.`);
    }
  }
}

async function enforceServiceExecutionPolicies(): Promise<void> {
  const now = Date.now();

  // 1. Auto-cancel if provider fails to arrive within 30 minutes of start time
  try {
    const unarrivedOrdersSnap = await firestore
      .collection("orders")
      .where("orderStatus", "in", ["confirmed", "provider_en_route"])
      .get();

    for (const docSnap of unarrivedOrdersSnap.docs) {
      const data = docSnap.data();
      if (data.serviceType === "consultation" || data.type === "consultation") continue;

      const dueMs = data.dueDate?.toMillis?.() || (data.scheduledDate ? new Date(data.scheduledDate).getTime() : null);
      if (typeof dueMs === "number" && now > dueMs + PROVIDER_AUTO_CANCEL_MS) {
        try {
          await resolveServiceOrderCancellation(
            docSnap.id,
            data,
            "cancelled_provider_no_show",
            "Provider failed to arrive within 30 minutes of scheduled start time."
          );
          logger.log(`✅ Order ${docSnap.id} auto-cancelled due to provider no-show (>30m).`);
        } catch (e: any) {
          logger.error(`❌ Failed to auto-cancel order ${docSnap.id} for provider no-show:`, e.message);
        }
      }
    }
  } catch (err: any) {
    logger.warn("⚠️ enforceServiceExecutionPolicies (unarrived) error:", err.message);
  }

  // 2. Auto-mark as client no-show if client fails to arrive/start within 25 minutes of provider arrival
  try {
    const waitingOrdersSnap = await firestore
      .collection("orders")
      .where("orderStatus", "==", "provider_arrived")
      .get();

    for (const docSnap of waitingOrdersSnap.docs) {
      const data = docSnap.data();
      if (data.serviceType === "consultation" || data.type === "consultation") continue;

      const arrivedMs = data.providerArrivedAt?.toMillis?.();
      if (typeof arrivedMs === "number" && now > arrivedMs + CLIENT_NO_SHOW_THRESHOLD_MS) {
        try {
          await resolveServiceOrderCancellation(
            docSnap.id,
            data,
            "cancelled_client_no_show",
            "Client failed to arrive within 25 minutes of provider arrival."
          );
          logger.log(`✅ Order ${docSnap.id} auto-marked as client no-show (>25m).`);
        } catch (e: any) {
          logger.error(`❌ Failed to auto-cancel order ${docSnap.id} for client no-show:`, e.message);
        }
      }
    }
  } catch (err: any) {
    logger.warn("⚠️ enforceServiceExecutionPolicies (waiting) error:", err.message);
  }
}

// Auto-approve safety net: a completed order the user never acts on must not hang
// the provider's payout forever. Approves orders that sat in `completed` past
// AUTO_APPROVE_AFTER_MS with no user action, setting autoApproved: true. Each order
// is re-read inside a transaction and only written if it is STILL completed, so a
// dispute that lands after the query cannot be stomped back to approved.
export const autoApproveCompletedOrders = onSchedule(
  {schedule: TIMING.SCHEDULER_AUTO_APPROVE, region: "us-central1", timeZone: "Africa/Lagos"},
  async () => {
    await autoCompleteEndedOnlineConsultations();
    await autoResolveAbandonedPhysicalConsultations();
    await enforceServiceExecutionPolicies();

    const now = Date.now();
    const threshold = now - TIMING.AUTO_APPROVE_AFTER_MS;

    // Single-equality query (no index needed); the age filter is applied in code
    // against statusHistory.completed.
    const snapshot = await firestore
      .collection("orders")
      .where("orderStatus", "==", "completed")
      .get();

    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      const completedMs = data.statusHistory?.completed?.toMillis?.();
      if (typeof completedMs !== "number") continue;
      if (completedMs > threshold) continue; // not old enough yet

      let approved = false;
      try {
        await firestore.runTransaction(async (tx) => {
          const fresh = await tx.get(docSnap.ref);
          if (!fresh.exists) return;
          // Re-check inside the transaction: a late approve/dispute wins.
          if (fresh.data()!.orderStatus !== "completed") return;
          tx.update(docSnap.ref, {
            "orderStatus": "approved",
            "autoApproved": true,
            "statusHistory.approved": admin.firestore.FieldValue.serverTimestamp(),
            "updatedAt": admin.firestore.FieldValue.serverTimestamp(),
          });
          approved = true;
        });
      } catch (error: any) {
        logger.error(`❌ autoApprove failed for order ${docSnap.id}:`, error.message);
        continue;
      }

      if (!approved) continue;
      logger.log(`✅ Order ${docSnap.id} auto-approved after window.`);

      // Settle escrow funds into the provider's wallet
      await settleOrderEscrow(docSnap.id, data, "auto_approved");

      // Notify both parties that the order auto-approved.
      const targets = [
        {uid: data.userId, body: "Your order was automatically approved after the review window."},
        {uid: data.providerId, body: `${data.userName || "The customer"}'s order auto-approved. Payment will be released.`},
      ];
      for (const t of targets) {
        if (!t.uid) continue;
        const uDoc = await firestore.collection("users").doc(t.uid).get();
        const token = uDoc.data()?.fcmToken;
        if (token) {
          await sendPushNotification(
            t.uid, token,
            "✅ Order Auto-Approved",
            t.body,
            {orderId: docSnap.id, type: "order_auto_approved", click_action: "OPEN_ORDER_DETAILS"}
          );
        }
      }
    }
  }
);

// =============================================================================
// Sweep activeCalls signalling docs a crashed/force-closed tab never cleaned
// up (the client-side pagehide handler only catches a graceful tab close).
// "Ringing" (never answered) can't legitimately last more than a few minutes;
// "connected" is bounded by the longest possible booked consultation
// (MAX_HOURS) plus a grace margin, so this never touches a call actually in
// progress.
// =============================================================================
export const cleanupStaleActiveCalls = onSchedule(
  {schedule: "every 15 minutes", region: "us-central1", timeZone: "Africa/Lagos"},
  async () => {
    const now = Date.now();
    const RINGING_STALE_AFTER_MS = 5 * 60 * 1000;
    const CONNECTED_STALE_AFTER_MS = (MAX_HOURS + 2) * 60 * 60 * 1000;

    const [staleRinging, staleConnected] = await Promise.all([
      firestore.collection("activeCalls").where("status", "==", "ringing").get(),
      firestore.collection("activeCalls").where("status", "==", "connected").get(),
    ]);

    let deleted = 0;
    for (const docSnap of [...staleRinging.docs, ...staleConnected.docs]) {
      const data = docSnap.data();
      const createdMs = data.createdAt?.toMillis?.();
      if (typeof createdMs !== "number") continue;
      const threshold = data.status === "ringing" ? RINGING_STALE_AFTER_MS : CONNECTED_STALE_AFTER_MS;
      if (now - createdMs > threshold) {
        await docSnap.ref.delete().catch(() => undefined);
        deleted++;
      }
    }
    if (deleted > 0) logger.log(`🧹 Cleaned up ${deleted} stale activeCalls doc(s).`);
  }
);

// =============================================================================
// FUNCTION: Resolve Order Dispute (Admin Callable)
// =============================================================================
export const resolveOrderDispute = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      if (!request.auth) throw new Error("Authentication required");
      const callerId = request.auth.uid;
      const isAdmin = await verifyAdminAuth(request);
      if (!isAdmin) {
        const adminSnap = await firestore.collection("admins").doc(callerId).get();
        if (!adminSnap.exists) {
          throw new Error("Unauthorized: Admin privileges required");
        }
      }

      const {orderId, resolution, adminNotes} = request.data;
      if (!orderId) throw new Error("orderId is required");
      if (resolution !== "release_to_provider" && resolution !== "refund_customer") {
        throw new Error("resolution must be 'release_to_provider' or 'refund_customer'");
      }

      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new Error("Order not found");
      const orderData = orderSnap.data()!;

      if (orderData.orderStatus !== "disputed") {
        throw new Error(`Cannot resolve order in status '${orderData.orderStatus}'. Only 'disputed' orders can be resolved.`);
      }

      const timestamp = admin.firestore.FieldValue.serverTimestamp();
      const resolutionData = {
        resolution,
        adminNotes: adminNotes?.trim() || "",
        resolvedBy: callerId,
        resolvedAt: timestamp,
      };

      if (resolution === "release_to_provider") {
        // Overrule dispute -> Approve order and release escrow funds to provider
        await orderRef.update({
          "orderStatus": "approved",
          "disputeResolution": resolutionData,
          "statusHistory.approved": timestamp,
          "updatedAt": timestamp,
        });

        await settleOrderEscrow(orderId, orderData, "admin_dispute_overruled");

        // Notify provider
        if (orderData.providerId) {
          const pDoc = await firestore.collection("users").doc(orderData.providerId).get();
          const pToken = pDoc.data()?.fcmToken;
          if (pToken) {
            await sendPushNotification(
              orderData.providerId,
              pToken,
              "🎉 Dispute Resolved: Payout Released",
              `The admin reviewed order ${orderId} and released your payment.`,
              {orderId, type: "dispute_resolved", click_action: "OPEN_ORDER_DETAILS"}
            );
          }
        }

        // Notify client
        if (orderData.userId) {
          const uDoc = await firestore.collection("users").doc(orderData.userId).get();
          const uToken = uDoc.data()?.fcmToken;
          if (uToken) {
            await sendPushNotification(
              orderData.userId,
              uToken,
              "ℹ️ Dispute Resolved",
              `The admin has concluded review of order ${orderId}. Payment was released to the provider.`,
              {orderId, type: "dispute_resolved", click_action: "OPEN_ORDER_DETAILS"}
            );
          }
        }
      } else if (resolution === "refund_customer") {
        // Refund customer -> Execute real wallet refund into customer's wallet
        const refundAmount = Number(orderData.totalAmount) || 0;
        const journalId = `order:${orderId}:dispute_refund`;

        await firestore.runTransaction(async (tx) => {
          const freshOrder = await tx.get(orderRef);
          if (!freshOrder.exists) throw new Error("Order not found");
          const fresh = freshOrder.data()!;
          if (fresh.orderStatus !== "disputed") {
            throw new Error("Order is no longer in disputed status");
          }
          if (fresh.escrowSettled || fresh.escrowRefunded) {
            throw new Error("This order's escrow has already been settled or refunded");
          }

          // Escrow → the customer's wallet, in full.
          if (toKobo(refundAmount) > 0) {
            await moveMoney(firestore, tx, {
              journalId,
              type: "dispute_refund",
              description: `Dispute on order ${orderId} resolved for the customer`,
              entries: new EntryBuilder()
                .debit(escrowAccountFor(fresh), toKobo(refundAmount))
                .credit(userWalletAccount(orderData.userId), toKobo(refundAmount))
                .entries,
              actor: {type: "admin", id: callerId},
              reason: adminNotes?.trim() || "Dispute resolved in the customer's favour",
              refs: {orderId},
              wallets: [{
                uid: orderData.userId,
                balanceDelta: refundAmount,
                counters: {totalRefunded: refundAmount},
                record: {
                  type: "dispute_refund",
                  title: `Dispute Refund: ${orderData.service?.subServiceName || orderData.service?.serviceName || orderData.consultationName || "Order"}`,
                  description: `Admin resolved dispute in your favor: ${adminNotes?.trim() || "Order refunded"}`,
                  orderId,
                  reference: `ref_${orderId}`,
                },
              }],
            });
          }

          tx.update(orderRef, {
            "orderStatus": "refunded",
            "escrowRefunded": true,
            "escrowRefundedAt": timestamp,
            refundAmount,
            "refundMethod": "wallet_credit",
            "settlementJournalId": journalId,
            "disputeResolution": resolutionData,
            "statusHistory.refunded": timestamp,
            "updatedAt": timestamp,
          });
        });


        // Notify client
        if (orderData.userId) {
          const uDoc = await firestore.collection("users").doc(orderData.userId).get();
          const uToken = uDoc.data()?.fcmToken;
          if (uToken) {
            await sendPushNotification(
              orderData.userId,
              uToken,
              "💰 Dispute Resolved: Refund Approved",
              `Your refund request for order ${orderId} was approved by the admin.`,
              {orderId, type: "dispute_resolved", click_action: "OPEN_ORDER_DETAILS"}
            );
          }
        }

        // Notify provider
        if (orderData.providerId) {
          const pDoc = await firestore.collection("users").doc(orderData.providerId).get();
          const pToken = pDoc.data()?.fcmToken;
          if (pToken) {
            await sendPushNotification(
              orderData.providerId,
              pToken,
              "⚠️ Dispute Resolved: Refund Issued",
              `The admin resolved order ${orderId} in favor of the customer.`,
              {orderId, type: "dispute_resolved", click_action: "OPEN_ORDER_DETAILS"}
            );
          }
        }
      }

      logger.log(`✅ Dispute resolved for order ${orderId} by ${callerId}: ${resolution}`);
      return {success: true, orderId, resolution};
    } catch (error: any) {
      logger.error("❌ resolveOrderDispute error:", error);
      throw new Error(error.message || "Failed to resolve order dispute");
    }
  }
);

const DISPUTE_REBUTTAL_WINDOW_MS = 48 * 60 * 60 * 1000;

// Lets the assigned provider respond to a dispute filed against their order —
// one written response plus optional evidence photo URLs — so the admin sees
// both sides before resolving, not just the client's disputeReason. Soft
// window: submission is only accepted within 48h of disputedAt, but admin's
// resolveOrderDispute is never blocked by this (see plan discussion).
export const submitDisputeRebuttal = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const callerId = request.auth.uid;
      const {orderId, rebuttalText, evidenceUrls} = request.data;

      if (!orderId) throw new HttpsError("invalid-argument", "orderId is required");
      if (typeof rebuttalText !== "string" || !rebuttalText.trim()) {
        throw new HttpsError("invalid-argument", "rebuttalText is required");
      }

      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found");
      const orderData = orderSnap.data()!;

      if (orderData.providerId !== callerId) {
        throw new HttpsError("permission-denied", "Unauthorized: only the assigned provider can respond to this dispute");
      }
      if (orderData.orderStatus !== "disputed") {
        throw new HttpsError("failed-precondition", `Cannot respond to an order in status '${orderData.orderStatus}'. Only 'disputed' orders accept a rebuttal.`);
      }
      if (orderData.disputeRebuttal) {
        throw new HttpsError("failed-precondition", "A response has already been submitted for this dispute.");
      }
      const disputedAtMs = orderData.disputedAt?.toMillis?.();
      if (typeof disputedAtMs === "number" && Date.now() - disputedAtMs > DISPUTE_REBUTTAL_WINDOW_MS) {
        throw new HttpsError("failed-precondition", "The 48-hour response window for this dispute has closed.");
      }

      const cleanEvidenceUrls = Array.isArray(evidenceUrls) ?
        evidenceUrls.filter((u: unknown) => typeof u === "string" && u.trim()).slice(0, 6) :
        [];

      await orderRef.update({
        disputeRebuttal: {
          text: rebuttalText.trim(),
          evidenceUrls: cleanEvidenceUrls,
          submittedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
      });

      await sendInAppNotificationAndPush(ALERT_RECIPIENT_UID, {
        title: "📝 Provider Responded to Dispute",
        body: `${orderData.providerName || "The provider"} submitted a response for order ${orderId}.`,
        category: "order",
        type: "dispute_rebuttal_submitted",
        link: `/admin/orders/${orderId}`,
        data: {orderId, type: "dispute_rebuttal_submitted", click_action: "OPEN_ORDER_DETAILS"},
      });

      logger.log(`✅ Dispute rebuttal submitted for order ${orderId} by ${callerId}`);
      return {success: true, orderId};
    } catch (error: any) {
      logger.error("❌ submitDisputeRebuttal error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error.message || "Failed to submit dispute response");
    }
  }
);


// After a service is approved, the client rates the provider and the service.
// The only writer of reviews and of the rating aggregates on users/services-catalog,
// so those stay backend-write-only. One review per order (doc id = orderId), and the
// order stamp plus both aggregate increments run in one transaction that re-reads the
// order and aborts if it is already rated, so a double tap cannot double count.
export const submitReview = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      if (!request.auth) throw new Error("User must be authenticated");
      const callerId = request.auth.uid;

      const {orderId, providerRating, serviceRating, comment} = request.data;
      if (!orderId) throw new Error("orderId is required");

      const inRange = (n: any) => typeof n === "number" && Number.isFinite(n) && n >= 1 && n <= 5;
      if (!inRange(providerRating) || !inRange(serviceRating)) {
        throw new Error("providerRating and serviceRating must be numbers between 1 and 5");
      }

      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new Error("Order not found");
      const order = orderSnap.data()!;

      if (order.userId !== callerId) {
        throw new Error("Unauthorized: only the order's client can review it");
      }
      if (order.orderStatus !== "approved" && order.orderStatus !== "refunded") {
        throw new Error("Only completed or resolved orders can be reviewed");
      }
      if (order.rating != null) {
        throw new Error("This order has already been reviewed");
      }

      const providerId = order.providerId;
      const serviceId = order.service?.serviceId;
      if (!serviceId) {
        throw new Error("This order has no service id; cannot aggregate the service rating");
      }

      // userName for public display, read once outside the transaction.
      const userDoc = await firestore.collection("users").doc(order.userId).get();
      const userName = userDoc.data()?.name || order.userName || "Anonymous";

      const reviewRef = firestore.collection("reviews").doc(orderId);
      const providerRef = firestore.collection("users").doc(providerId);
      const catalogRef = firestore.collection("services-catalog").doc(serviceId);

      const cleanComment = typeof comment === "string" ? comment.trim().slice(0, 1000) : "";

      await firestore.runTransaction(async (tx) => {
        // All reads first (Firestore transaction rule).
        const freshOrder = await tx.get(orderRef);
        if (!freshOrder.exists) throw new Error("Order not found");
        if (freshOrder.data()!.rating != null) {
          throw new Error("This order has already been reviewed");
        }
        const providerSnap = await tx.get(providerRef);
        const catalogSnap = await tx.get(catalogRef);

        const provSum = (providerSnap.data()?.ratingSum || 0) + providerRating;
        const provCount = (providerSnap.data()?.ratingCount || 0) + 1;
        const svcSum = (catalogSnap.data()?.serviceRatingSum || 0) + serviceRating;
        const svcCount = (catalogSnap.data()?.serviceRatingCount || 0) + 1;

        // reviews/{orderId}: one per order by construction.
        tx.set(reviewRef, {
          orderId,
          userId: order.userId,
          providerId,
          serviceId,
          providerRating,
          serviceRating,
          comment: cleanComment,
          userName,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        // Stamp the order so the prompt disappears and re-submits are blocked.
        tx.update(orderRef, {
          rating: providerRating,
          serviceRating,
          review: cleanComment,
          ratedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        // Running counters (merge so first-ever review creates the fields).
        tx.set(providerRef, {
          ratingSum: provSum,
          ratingCount: provCount,
          rating: provSum / provCount,
        }, {merge: true});

        tx.set(catalogRef, {
          serviceRatingSum: svcSum,
          serviceRatingCount: svcCount,
          rating: svcSum / svcCount,
        }, {merge: true});
      });

      // Notify the provider they received a rating.
      const providerDoc = await firestore.collection("users").doc(providerId).get();
      const providerToken = providerDoc.data()?.fcmToken;
      if (providerToken) {
        await sendPushNotification(
          providerId, providerToken,
          "⭐ New Review",
          `${userName} rated your service ${providerRating}/5.`,
          {orderId, type: "review_received", click_action: "OPEN_ORDER_DETAILS"}
        );
      }

      logger.log(`✅ Review submitted for order ${orderId} by ${callerId}`);
      return {success: true, reviewId: orderId};
    } catch (error: any) {
      logger.error("❌ submitReview error:", error);
      throw new Error(error.message || "Failed to submit review");
    }
  }
);


// ============================================================================
// COURSES SYSTEM: PAYMENTS, EXAMS & CERTIFICATION
// ============================================================================

export const submitCourseExam = onCall(
  {region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) {
        throw new HttpsError("unauthenticated", "User must be authenticated to submit exam");
      }
      const userId = request.auth.uid;
      const {courseId, answers} = request.data || {}; // answers: Record<string, number | string>

      if (!courseId || !answers) {
        throw new HttpsError("invalid-argument", "Missing required fields: courseId, answers");
      }

      const courseDoc = await firestore.collection("courses").doc(courseId).get();
      if (!courseDoc.exists) {
        throw new HttpsError("not-found", "Course not found");
      }
      const courseData = courseDoc.data()!;
      const examConfig = courseData.examConfig || {};
      const questions = examConfig.questions || [];

      const enrollmentId = `${userId}_${courseId}`;
      const enrollmentRef = firestore.collection("courseEnrollments").doc(enrollmentId);
      const enrollmentSnap = await enrollmentRef.get();
      if (!enrollmentSnap.exists) {
        throw new HttpsError("not-found", "Enrollment record not found for this course. Please ensure you are enrolled.");
      }

      const enrollmentData = enrollmentSnap.data()!;
      if (enrollmentData.paymentStatus !== "paid") {
        throw new HttpsError("permission-denied", "Active paid enrollment is required to take and submit this exam.");
      }

      // Check 1: Enforce scheduled exam date if required
      const scheduleType = examConfig.scheduleType || "anytime";
      if (scheduleType !== "anytime") {
        const todayStr = new Date().toISOString().split("T")[0];
        const schedule = enrollmentData.examSchedule;
        if (schedule?.status !== "scheduled" || schedule.scheduledDate !== todayStr) {
          throw new HttpsError("failed-precondition", "This exam can only be taken on your scheduled exam date. Please schedule your date from the course dashboard.");
        }
      }

      const attempts = enrollmentData.examAttempts || [];
      const baseMaxAttempts = examConfig.maxAttempts || 3;
      const additionalAttempts = Number(enrollmentData.additionalMaxAttempts || 0);
      const maxAttempts = baseMaxAttempts + additionalAttempts;

      // Check 2: Check max attempts
      if (attempts.length >= maxAttempts) {
        throw new HttpsError("failed-precondition", `You have reached the maximum allowed attempts (${maxAttempts}) for this exam.`);
      }

      // Check 3: Enforce cooldown hours between attempts
      const cooldownHours = Number(examConfig.cooldownHours || 0);
      if (cooldownHours > 0 && attempts.length > 0) {
        const lastAttempt = attempts[attempts.length - 1];
        const lastSubmittedAt = lastAttempt.submittedAt?.toDate ?
          lastAttempt.submittedAt.toDate() :
          (lastAttempt.submittedAt ? new Date(lastAttempt.submittedAt) : null);
        if (lastSubmittedAt) {
          const hoursElapsed = (Date.now() - lastSubmittedAt.getTime()) / (1000 * 60 * 60);
          if (hoursElapsed < cooldownHours && !lastAttempt.passed) {
            const hoursRemaining = Math.max(1, Math.ceil(cooldownHours - hoursElapsed));
            throw new HttpsError("failed-precondition", `Cooldown in effect. Please wait ${hoursRemaining} hour(s) before attempting again.`);
          }
        }
      }

      // The answer key lives in the provider/admin-only courseAnswerKeys
      // collection, not on the public course doc. Look it up securely here.
      const answerKeyDoc = await firestore.collection("courseAnswerKeys").doc(courseId).get();
      const answerKeyMap: Record<string, number> = {};
      (answerKeyDoc.data()?.questions || []).forEach((entry: any) => {
        answerKeyMap[entry.id] = entry.correctOptionIndex;
      });

      let totalPoints = 0;
      let earnedPoints = 0;
      let hasSubjectiveQuestions = false;

      questions.forEach((q: any) => {
        const pts = q.points || 1;
        totalPoints += pts;
        if (q.type === "multiple_choice" || q.type === "single_choice" || !q.type) {
          const studentAns = answers[q.id];
          if (studentAns !== undefined && Number(studentAns) === Number(answerKeyMap[q.id])) {
            earnedPoints += pts;
          }
        } else if (q.type === "open_ended") {
          hasSubjectiveQuestions = true;
        }
      });

      const passingThreshold = examConfig.passingScorePercentage || 70;
      const objectiveScorePercentage = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
      const passed = !hasSubjectiveQuestions && objectiveScorePercentage >= passingThreshold;
      const attemptNumber = attempts.length + 1;

      let certificateId = enrollmentData.certificateId || null;
      const certificationEnabled = courseData.certificationEnabled !== false;

      // If fully objective, passed, certification enabled, and no prior certificate, issue certificate
      if (passed && certificationEnabled && !certificateId) {
        certificateId = newCertificateId();
        const certRef = firestore.collection("certificates").doc(certificateId);

        await certRef.set({
          id: certificateId,
          userId,
          studentName: enrollmentData.userName || "Learner",
          courseId,
          courseTitle: courseData.title || "Course",
          providerId: courseData.providerId || "",
          providerName: courseData.providerName || "Course Instructor",
          instructorSignatureUrl: courseData.instructorSignatureUrl || "",
          issueDate: admin.firestore.FieldValue.serverTimestamp(),
          finalGrade: objectiveScorePercentage,
          enrollmentId,
          verificationUrl: `/verify-certificate/${certificateId}`,
          isValid: true,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      } else if (passed && certificateId && objectiveScorePercentage > (enrollmentData.finalGradePercentage || 0)) {
        // If student retook and achieved a higher score, update their verified certificate,
        // and only theirs: the id comes from the enrollment, so check who it was issued to.
        try {
          const certRef = firestore.collection("certificates").doc(certificateId);
          const certSnap = await certRef.get();
          if (certSnap.exists && certSnap.data()?.userId === userId && certSnap.data()?.courseId === courseId) {
            await certRef.update({
              finalGrade: objectiveScorePercentage,
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          } else {
            logger.warn(`⚠️ Enrollment ${enrollmentId} points at certificate ${certificateId}, which isn't this student's; not updating it`);
          }
        } catch (certErr) {
          logger.error("Failed to update certificate grade:", certErr);
        }
      }

      const now = new Date();
      const newAttempt = {
        attemptNumber,
        startedAt: now,
        submittedAt: now,
        answers,
        objectiveScore: objectiveScorePercentage,
        totalScorePercentage: hasSubjectiveQuestions ? objectiveScorePercentage : objectiveScorePercentage,
        passed,
        gradedBy: hasSubjectiveQuestions ? "pending_instructor" : "auto",
        status: hasSubjectiveQuestions ? "needs_review" : "graded",
        gradedAt: now,
      };

      const updatePayload: Record<string, any> = {
        "examSchedule.status": hasSubjectiveQuestions ? "submitted" : "graded",
        "examAttempts": admin.firestore.FieldValue.arrayUnion(newAttempt),
        "passed": hasSubjectiveQuestions ? Boolean(enrollmentData.passed) : Boolean(enrollmentData.passed || passed),
        "updatedAt": admin.firestore.FieldValue.serverTimestamp(),
      };

      // Only set finalGradePercentage if completely auto-graded or existing grade was already established
      if (!hasSubjectiveQuestions) {
        const bestScore = Math.max(objectiveScorePercentage, Number(enrollmentData.finalGradePercentage) || 0);
        updatePayload["finalGradePercentage"] = bestScore;
      }

      if (certificateId) {
        updatePayload.certificateId = certificateId;
      }
      if (passed && !enrollmentData.certificateIssuedAt) {
        updatePayload.certificateIssuedAt = admin.firestore.FieldValue.serverTimestamp();
      }

      await enrollmentRef.update(updatePayload);

      // Written answers wait for the instructor; tell them there's one to grade.
      const instructorId = String(courseData.providerId || courseData.instructorId || courseData.userId || "");
      if (hasSubjectiveQuestions && instructorId) {
        await sendInAppNotificationAndPush(instructorId, {
          title: "📝 Exam to grade",
          body: `${enrollmentData.userName || "A student"} submitted the ${courseData.title || "course"} exam. It has written answers for you to grade.`,
          category: "order",
          type: "course_exam_submitted",
          link: `/bookings/grade-candidate?enrollmentId=${enrollmentRef.id}`,
          data: {type: "course_exam_submitted", enrollmentId: enrollmentRef.id, courseId: String(enrollmentData.courseId || "")},
        }).catch((e) => logger.warn("Exam-to-grade notification error:", e));
      }

      return {
        success: true,
        score: objectiveScorePercentage,
        passed,
        hasSubjectiveQuestions,
        certificateId,
      };
    } catch (error: any) {
      logger.error("❌ submitCourseExam error:", error);
      if (error instanceof HttpsError) {
        throw error;
      }
      throw new HttpsError("internal", error.message || "Failed to submit course exam");
    }
  }
);

/**
 * A new certificate id: the year, a millisecond timestamp and a random suffix, so two
 * certificates issued in the same year can't collide (a 4-digit suffix alone allowed 9,000).
 * @return {string} The id, e.g. EB-CERT-2026-MH2K9Q1Z-4821.
 */
function newCertificateId(): string {
  return `EB-CERT-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
}

/**
 * An instructor's or admin's exam score: a number from 0 to 100.
 * @param {unknown} raw What the client sent.
 * @return {number} The score.
 */
function parseExamScore(raw: unknown): number {
  const score = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100) {
    throw new HttpsError("invalid-argument", "The score must be a number from 0 to 100");
  }
  return score;
}

/**
 * Keep an existing certificate in step with a new grade. Below the pass mark it is revoked
 * (marked as revoked for a re-grade); a later passing grade reinstates only a certificate
 * revoked that way, never one an admin revoked. Only touches the student's own certificate.
 * @param {string | undefined} certificateId The enrollment's certificate, if any.
 * @param {any} enrollmentData The enrollment.
 * @param {boolean} passed Whether the new grade passes.
 * @param {number} score The new grade.
 */
async function syncCertificateWithGrade(certificateId: string | undefined, enrollmentData: any, passed: boolean, score: number): Promise<void> {
  if (!certificateId) return;
  const ref = firestore.collection("certificates").doc(certificateId);
  const snap = await ref.get();
  const cert = snap.data();
  if (!cert || cert.userId !== enrollmentData.userId || cert.courseId !== enrollmentData.courseId) return;
  const now = admin.firestore.FieldValue.serverTimestamp();
  if (passed) {
    const update: Record<string, unknown> = {finalGrade: score, updatedAt: now};
    if (cert.isValid === false && cert.revokedFor === "regrade") {
      Object.assign(update, {
        isValid: true,
        revokedFor: admin.firestore.FieldValue.delete(),
        revokedAt: admin.firestore.FieldValue.delete(),
        revokeReason: admin.firestore.FieldValue.delete(),
      });
    }
    await ref.update(update);
  } else if (cert.isValid !== false) {
    await ref.update({
      isValid: false, revokedFor: "regrade", revokedAt: now, updatedAt: now,
      revokeReason: `Re-graded to ${score}%, below the pass mark`,
    });
  }
}

export const gradeStudentCourseExam = onCall(
  {region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) {
        throw new HttpsError("unauthenticated", "User must be authenticated");
      }
      const providerId = request.auth.uid;
      const {enrollmentId, finalScorePercentage, feedback} = request.data || {};

      if (!enrollmentId || finalScorePercentage === undefined) {
        throw new HttpsError("invalid-argument", "Missing enrollmentId or finalScorePercentage");
      }
      const score = parseExamScore(finalScorePercentage);

      const enrollmentRef = firestore.collection("courseEnrollments").doc(enrollmentId);
      const enrollmentSnap = await enrollmentRef.get();
      if (!enrollmentSnap.exists) {
        throw new HttpsError("not-found", "Enrollment not found");
      }

      const enrollmentData = enrollmentSnap.data()!;
      const isAdminCaller = await verifyAdminAuth(request);
      let isAuthorized =
        enrollmentData.providerId === providerId ||
        enrollmentData.instructorId === providerId ||
        enrollmentData.expertId === providerId ||
        isAdminCaller;

      if (!isAuthorized && enrollmentData.courseId) {
        try {
          const cSnap = await firestore.collection("courses").doc(enrollmentData.courseId).get();
          if (cSnap.exists) {
            const cData = cSnap.data()!;
            if (
              cData.providerId === providerId ||
              cData.instructorId === providerId ||
              cData.expertId === providerId ||
              cData.userId === providerId
            ) {
              isAuthorized = true;
            }
          }
        } catch (cErr) {
          logger.warn("Could not check parent course doc for grading authorization:", cErr);
        }
      }

      if (!isAuthorized) {
        throw new HttpsError("permission-denied", "Unauthorized to grade this exam");
      }
      if (enrollmentData.userId === providerId && !isAdminCaller) {
        throw new HttpsError("permission-denied", "You can't grade your own exam");
      }
      // While a dispute is open the admin decides (resolveExamGradeDispute); the instructor
      // answers it with a rebuttal instead of changing the grade underneath the review.
      if (enrollmentData.disputeStatus === "open" && !isAdminCaller) {
        throw new HttpsError("failed-precondition", "This grade is disputed and an admin is reviewing it. Add your response to the dispute instead.");
      }

      // Check: Candidate must have actually submitted an attempt before grading
      const attempts = enrollmentData.examAttempts || [];
      if (!attempts || attempts.length === 0) {
        throw new HttpsError("failed-precondition", "Cannot grade exam: candidate has not submitted any exam attempts yet.");
      }

      const courseDoc = await firestore.collection("courses").doc(enrollmentData.courseId).get();
      const courseData = courseDoc.data() || {};
      const passingScore = courseData.examConfig?.passingScorePercentage || 70;
      const passed = score >= passingScore;
      const certificationEnabled = courseData.certificationEnabled !== false;

      let certificateId = enrollmentData.certificateId;
      // A re-grade moves an existing certificate with it (revoked below the pass mark).
      await syncCertificateWithGrade(certificateId, enrollmentData, passed, score);
      if (passed && certificationEnabled && !certificateId) {
        certificateId = newCertificateId();
        await firestore.collection("certificates").doc(certificateId).set({
          id: certificateId,
          userId: enrollmentData.userId,
          studentName: enrollmentData.userName || "Learner",
          courseId: enrollmentData.courseId,
          courseTitle: enrollmentData.courseTitle || courseData.title || "Course",
          providerId,
          providerName: courseData.providerName || "Course Instructor",
          instructorSignatureUrl: courseData.instructorSignatureUrl || "",
          issueDate: admin.firestore.FieldValue.serverTimestamp(),
          finalGrade: score,
          enrollmentId,
          verificationUrl: `/verify-certificate/${certificateId}`,
          isValid: true,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }

      // Update the latest attempt record so examAttempts history reflects the final grade
      const updatedAttempts = [...attempts];
      const lastAttemptIdx = updatedAttempts.length - 1;
      if (lastAttemptIdx >= 0) {
        const prevObjective = updatedAttempts[lastAttemptIdx].objectiveScore || 0;
        updatedAttempts[lastAttemptIdx] = {
          ...updatedAttempts[lastAttemptIdx],
          totalScorePercentage: score,
          subjectiveScore: Math.max(0, score - prevObjective),
          passed,
          gradedBy: providerId,
          status: "graded",
          instructorFeedback: feedback || "",
          gradedAt: new Date(),
        };
      }

      // Record every grading action in gradeHistory for complete audit trail
      const gradeHistoryEntry: Record<string, any> = {
        finalScorePercentage: score,
        passed,
        feedback: feedback || "",
        gradedBy: providerId,
        gradedAt: new Date(),
      };
      if (enrollmentData.finalGradePercentage !== undefined) {
        gradeHistoryEntry.previousScore = enrollmentData.finalGradePercentage;
        gradeHistoryEntry.previousPassed = Boolean(enrollmentData.passed);
      }

      const updatePayload: Record<string, any> = {
        "examSchedule.status": "graded",
        "finalGradePercentage": score,
        passed,
        "instructorFeedback": feedback || "",
        "examAttempts": updatedAttempts,
        "gradeHistory": admin.firestore.FieldValue.arrayUnion(gradeHistoryEntry),
        "updatedAt": admin.firestore.FieldValue.serverTimestamp(),
      };
      if (certificateId) {
        updatePayload.certificateId = certificateId;
      }
      if (passed && !enrollmentData.certificateIssuedAt) {
        updatePayload.certificateIssuedAt = admin.firestore.FieldValue.serverTimestamp();
      }

      await enrollmentRef.update(updatePayload);

      const courseTitle = enrollmentData.courseTitle || courseData.title || "your course";
      await sendInAppNotificationAndPush(String(enrollmentData.userId || ""), passed ? {
        title: "🎉 You passed!",
        body: `Your ${courseTitle} exam was graded: ${score}%.` +
          (certificateId ? " Your certificate is ready." : ""),
        category: "order",
        type: "course_exam_graded",
        link: certificateId ? `/verify-certificate/${certificateId}` : `/courses/${enrollmentData.courseId}`,
        data: {type: "course_exam_graded", enrollmentId, courseId: String(enrollmentData.courseId || "")},
      } : {
        title: "Exam graded",
        body: `Your ${courseTitle} exam was graded: ${score}% (pass mark ${passingScore}%).` +
          (feedback ? " Read your instructor's feedback, then try again." : " You can try again."),
        category: "order",
        type: "course_exam_graded",
        link: `/courses/${enrollmentData.courseId}`,
        data: {type: "course_exam_graded", enrollmentId, courseId: String(enrollmentData.courseId || "")},
      }).catch((e) => logger.warn("Exam graded notification error:", e));

      return {
        success: true,
        message: "Exam graded successfully",
        finalScorePercentage: score,
        passed,
        certificateId,
      };
    } catch (error: any) {
      logger.error("❌ gradeStudentCourseExam error:", error);
      if (error instanceof HttpsError) {
        throw error;
      }
      throw new HttpsError("internal", error.message || "Failed to grade student exam");
    }
  }
);

/**
 * Admin action: approve a course pending moderation review, making it live
 * in the public catalog.
 */
export const approveCourse = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    const isAdminCaller = await verifyAdminAuth(request);
    if (!isAdminCaller) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");

    const {courseId} = request.data || {};
    if (!courseId) throw new HttpsError("invalid-argument", "courseId is required");

    const courseRef = firestore.collection("courses").doc(courseId);

    try {
      let providerId = "";
      let courseTitle = "";
      await firestore.runTransaction(async (t) => {
        const snap = await t.get(courseRef);
        if (!snap.exists) throw new Error("Course not found");

        const data = snap.data()!;
        if (data.status !== "pendingReview") {
          throw new Error(`Cannot approve course in status '${data.status}'. Must be 'pendingReview'.`);
        }
        providerId = data.providerId;
        courseTitle = data.title || "Your course";

        t.update(courseRef, {
          status: "published",
          approvedBy: request.auth?.uid,
          approvedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });

      if (providerId) {
        await sendInAppNotificationAndPush(providerId, {
          title: "Course Approved",
          body: `"${courseTitle}" passed review and is now live in the catalog.`,
          category: "system",
          type: "course_approved",
          link: `/field-experts/course-details/${courseId}`,
        });
      }

      logger.log(`✅ Course ${courseId} approved by admin`);
      return {success: true, message: "Course approved successfully"};
    } catch (error: any) {
      logger.error("❌ approveCourse error:", error);
      throw new HttpsError("invalid-argument", error.message || "Failed to approve course");
    }
  }
);

/**
 * Admin action: reject a course pending moderation review.
 */
export const rejectCourse = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    const isAdminCaller = await verifyAdminAuth(request);
    if (!isAdminCaller) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");

    const {courseId, reason} = request.data || {};
    if (!courseId) throw new HttpsError("invalid-argument", "courseId is required");

    const courseRef = firestore.collection("courses").doc(courseId);

    try {
      let providerId = "";
      let courseTitle = "";
      await firestore.runTransaction(async (t) => {
        const snap = await t.get(courseRef);
        if (!snap.exists) throw new Error("Course not found");

        const data = snap.data()!;
        if (data.status !== "pendingReview") {
          throw new Error(`Cannot reject course in status '${data.status}'. Must be 'pendingReview'.`);
        }
        providerId = data.providerId;
        courseTitle = data.title || "Your course";

        t.update(courseRef, {
          status: "rejected",
          rejectionReason: reason || "Did not meet review guidelines",
          rejectedBy: request.auth?.uid,
          rejectedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });

      if (providerId) {
        await sendInAppNotificationAndPush(providerId, {
          title: "Course Rejected",
          body: `"${courseTitle}" was not approved: ${reason || "Did not meet review guidelines"}`,
          category: "system",
          type: "course_rejected",
          link: `/field-experts/course-details/${courseId}`,
        });
      }

      logger.log(`✅ Course ${courseId} rejected by admin`);
      return {success: true, message: "Course rejected"};
    } catch (error: any) {
      logger.error("❌ rejectCourse error:", error);
      throw new HttpsError("invalid-argument", error.message || "Failed to reject course");
    }
  }
);

/**
 * Admin action: pull a live course from the public catalog (e.g. a policy
 * issue found after publishing). Existing enrollments/certificates are left
 * untouched — this only blocks new enrollments via the catalog.
 */
export const unpublishCourse = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    const isAdminCaller = await verifyAdminAuth(request);
    if (!isAdminCaller) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");

    const {courseId, reason} = request.data || {};
    if (!courseId) throw new HttpsError("invalid-argument", "courseId is required");

    const courseRef = firestore.collection("courses").doc(courseId);

    try {
      let providerId = "";
      let courseTitle = "";
      await firestore.runTransaction(async (t) => {
        const snap = await t.get(courseRef);
        if (!snap.exists) throw new Error("Course not found");

        const data = snap.data()!;
        if (data.status !== "published") {
          throw new Error(`Cannot unpublish course in status '${data.status}'. Must be 'published'.`);
        }
        providerId = data.providerId;
        courseTitle = data.title || "Your course";

        t.update(courseRef, {
          status: "unpublished",
          unpublishReason: reason || "Removed by administrator",
          unpublishedBy: request.auth?.uid,
          unpublishedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });

      if (providerId) {
        await sendInAppNotificationAndPush(providerId, {
          title: "Course Unpublished",
          body: `"${courseTitle}" was removed from the catalog: ${reason || "Removed by administrator"}`,
          category: "system",
          type: "course_unpublished",
          link: `/field-experts/course-details/${courseId}`,
        });
      }

      logger.log(`✅ Course ${courseId} unpublished by admin`);
      return {success: true, message: "Course unpublished"};
    } catch (error: any) {
      logger.error("❌ unpublishCourse error:", error);
      throw new HttpsError("invalid-argument", error.message || "Failed to unpublish course");
    }
  }
);

/**
 * Admin action: revoke a fraudulently-issued or erroneous certificate.
 */
export const revokeCertificate = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    const isAdminCaller = await verifyAdminAuth(request);
    if (!isAdminCaller) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");

    const {certificateId, reason} = request.data || {};
    if (!certificateId) throw new HttpsError("invalid-argument", "certificateId is required");

    const certRef = firestore.collection("certificates").doc(certificateId);

    try {
      let userId = "";
      let courseTitle = "";
      await firestore.runTransaction(async (t) => {
        const snap = await t.get(certRef);
        if (!snap.exists) throw new Error("Certificate not found");

        const data = snap.data()!;
        if (data.isValid === false) throw new Error("Certificate is already revoked");
        userId = data.userId;
        courseTitle = data.courseTitle || "your course";

        t.update(certRef, {
          isValid: false,
          revokedBy: request.auth?.uid,
          revokedAt: admin.firestore.FieldValue.serverTimestamp(),
          revokeReason: reason || "Revoked by administrator",
        });
      });

      if (userId) {
        await sendInAppNotificationAndPush(userId, {
          title: "Certificate Revoked",
          body: `Your certificate for "${courseTitle}" has been revoked: ${reason || "Revoked by administrator"}`,
          category: "system",
          type: "certificate_revoked",
          link: `/verify-certificate/${certificateId}`,
          data: {certificateId, type: "certificate_revoked"},
        });
      }

      logger.log(`✅ Certificate ${certificateId} revoked by admin`);
      return {success: true, message: "Certificate revoked"};
    } catch (error: any) {
      logger.error("❌ revokeCertificate error:", error);
      throw new HttpsError("invalid-argument", error.message || "Failed to revoke certificate");
    }
  }
);

/**
 * Student action: flag a hand-graded exam result as disputed. Only allowed
 * once the exam has actually been graded by an instructor, and only one
 * open dispute at a time. Supports category and specific disputed question IDs.
 */
export const flagExamGradeDispute = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

    const {enrollmentId, reason, category, disputedQuestionIds} = request.data || {};
    if (!enrollmentId || !reason) {
      throw new HttpsError("invalid-argument", "enrollmentId and reason are required");
    }

    const enrollmentRef = firestore.collection("courseEnrollments").doc(enrollmentId);

    try {
      let enrollmentSnapshotData: any = null;
      await firestore.runTransaction(async (t) => {
        const snap = await t.get(enrollmentRef);
        if (!snap.exists) throw new Error("Enrollment not found");

        const data = snap.data()!;
        enrollmentSnapshotData = data;
        if (data.userId !== request.auth!.uid) {
          throw new Error("You can only dispute your own exam result");
        }
        if (data.examSchedule?.status !== "graded") {
          throw new Error("Only a graded exam result can be disputed");
        }
        if (data.disputeStatus === "open") {
          throw new Error("This exam result already has an open dispute");
        }

        t.update(enrollmentRef, {
          disputeStatus: "open",
          disputeCategory: category || "other",
          disputeReason: reason.trim(),
          disputedQuestionIds: Array.isArray(disputedQuestionIds) ? disputedQuestionIds : [],
          disputedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });

      // Notify the course provider about the dispute
      let targetProviderId = enrollmentSnapshotData?.providerId;
      let targetCourseTitle = enrollmentSnapshotData?.courseTitle || "your course";
      if (!targetProviderId && enrollmentSnapshotData?.courseId) {
        try {
          const cDoc = await firestore.collection("courses").doc(enrollmentSnapshotData.courseId).get();
          if (cDoc.exists) {
            targetProviderId = cDoc.data()?.providerId;
            targetCourseTitle = cDoc.data()?.title || targetCourseTitle;
          }
        } catch (cErr) {
          logger.warn("Could not retrieve course for provider notification:", cErr);
        }
      }

      if (targetProviderId) {
        try {
          await sendInAppNotificationAndPush(targetProviderId, {
            title: "⚠️ Exam Grade Disputed",
            body: `${enrollmentSnapshotData?.userName || "A student"} has disputed their exam grade in "${targetCourseTitle}".`,
            category: "system",
            type: "exam_dispute_flagged",
            link: `/bookings/grade-candidate?enrollmentId=${enrollmentId}`,
          });
        } catch (notifErr) {
          logger.error("Failed to notify provider of exam dispute:", notifErr);
        }
      }

      logger.log(`✅ Exam grade dispute opened for enrollment ${enrollmentId}`);
      return {success: true, message: "Dispute submitted"};
    } catch (error: any) {
      logger.error("❌ flagExamGradeDispute error:", error);
      throw new HttpsError("invalid-argument", error.message || "Failed to submit dispute");
    }
  }
);

/**
 * Provider action: submit a rebuttal or clarification to an open course exam dispute.
 */
export const submitCourseDisputeRebuttal = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

    const {enrollmentId, rebuttal} = request.data || {};
    if (!enrollmentId || !rebuttal || !rebuttal.trim()) {
      throw new HttpsError("invalid-argument", "enrollmentId and rebuttal are required");
    }

    const enrollmentRef = firestore.collection("courseEnrollments").doc(enrollmentId);

    try {
      const snap = await enrollmentRef.get();
      if (!snap.exists) throw new HttpsError("not-found", "Enrollment not found");

      const data = snap.data()!;
      let isProvider =
        data.providerId === request.auth.uid ||
        data.instructorId === request.auth.uid ||
        data.expertId === request.auth.uid;
      const isAdminCaller = await verifyAdminAuth(request);

      if (!isProvider && !isAdminCaller && data.courseId) {
        try {
          const courseSnap = await firestore.collection("courses").doc(data.courseId).get();
          if (courseSnap.exists) {
            const cData = courseSnap.data()!;
            if (
              cData.providerId === request.auth.uid ||
              cData.instructorId === request.auth.uid ||
              cData.expertId === request.auth.uid ||
              cData.userId === request.auth.uid
            ) {
              isProvider = true;
            }
          }
        } catch (cErr) {
          logger.warn("Could not check parent course doc for instructor:", cErr);
        }
      }

      if (!isProvider && !isAdminCaller) {
        throw new HttpsError("permission-denied", "Only the course instructor or an admin can submit a rebuttal");
      }

      if (data.disputeStatus && !["open", "disputed", "pending"].includes(data.disputeStatus)) {
        throw new HttpsError("failed-precondition", "Dispute is not currently open for rebuttal");
      }

      await enrollmentRef.update({
        providerRebuttal: rebuttal.trim(),
        providerRebuttalAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      logger.log(`✅ Exam dispute rebuttal recorded for enrollment ${enrollmentId}`);
      return {success: true, message: "Rebuttal submitted successfully"};
    } catch (error: any) {
      logger.error("❌ submitCourseDisputeRebuttal error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error.message || "Failed to submit rebuttal");
    }
  }
);

/**
 * Admin action: resolve an open exam-grade dispute, either upholding the
 * existing grade, overriding it with a new score %, or granting a free retake.
 */
export const resolveExamGradeDispute = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    const isAdminCaller = await verifyAdminAuth(request);
    if (!isAdminCaller) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");

    const {enrollmentId, resolution, overrideScorePercentage, adminNotes} = request.data || {};
    if (!enrollmentId || !resolution) {
      throw new HttpsError("invalid-argument", "enrollmentId and resolution are required");
    }
    if (resolution !== "uphold" && resolution !== "override" && resolution !== "grant_retake") {
      throw new HttpsError("invalid-argument", "resolution must be 'uphold', 'override', or 'grant_retake'");
    }
    if (resolution === "override" && overrideScorePercentage === undefined) {
      throw new HttpsError("invalid-argument", "overrideScorePercentage is required when overriding");
    }
    const overrideScore = resolution === "override" ? parseExamScore(overrideScorePercentage) : undefined;

    const enrollmentRef = firestore.collection("courseEnrollments").doc(enrollmentId);

    try {
      const enrollmentSnap = await enrollmentRef.get();
      if (!enrollmentSnap.exists) throw new HttpsError("not-found", "Enrollment not found");

      const enrollmentData = enrollmentSnap.data()!;
      if (enrollmentData.disputeStatus !== "open") {
        throw new HttpsError("failed-precondition", "This enrollment has no open dispute");
      }

      const adminUid = request.auth!.uid;
      let certificateId = enrollmentData.certificateId;

      const updatePayload: Record<string, any> = {
        disputeStatus: "resolved",
        disputeResolution: {
          resolvedBy: adminUid,
          resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
          adminNotes: adminNotes || "",
          resolution,
          overrode: resolution === "override",
          grantedRetake: resolution === "grant_retake",
          overrideScore,
        },
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      if (resolution === "override") {
        const courseDoc = await firestore.collection("courses").doc(enrollmentData.courseId).get();
        const courseData = courseDoc.data() || {};
        const passingScore = courseData.examConfig?.passingScorePercentage || 70;
        const score = overrideScore as number;
        const passed = score >= passingScore;

        // An existing certificate follows the new grade (revoked below the pass mark).
        await syncCertificateWithGrade(certificateId, enrollmentData, passed, score);
        if (passed && !certificateId) {
          certificateId = newCertificateId();
          // create(), not set(): never overwrite a certificate that already has this id.
          await firestore.collection("certificates").doc(certificateId).create({
            id: certificateId,
            userId: enrollmentData.userId,
            studentName: enrollmentData.userName || "Learner",
            courseId: enrollmentData.courseId,
            courseTitle: enrollmentData.courseTitle || courseData.title || "Course",
            providerId: enrollmentData.providerId || "",
            providerName: courseData.providerName || "Course Instructor",
            instructorSignatureUrl: courseData.instructorSignatureUrl || "",
            issueDate: admin.firestore.FieldValue.serverTimestamp(),
            finalGrade: score,
            enrollmentId,
            verificationUrl: `/verify-certificate/${certificateId}`,
            isValid: true,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }

        const gradeHistoryEntry: Record<string, any> = {
          finalScorePercentage: score,
          passed,
          feedback: adminNotes || "Dispute resolution override by admin",
          gradedBy: adminUid,
          gradedAt: new Date(),
          previousScore: enrollmentData.finalGradePercentage,
          previousPassed: Boolean(enrollmentData.passed),
        };

        updatePayload.finalGradePercentage = score;
        updatePayload.passed = passed;
        updatePayload.gradeHistory = admin.firestore.FieldValue.arrayUnion(gradeHistoryEntry);
        if (certificateId) updatePayload.certificateId = certificateId;
        if (passed && !enrollmentData.certificateIssuedAt) {
          updatePayload.certificateIssuedAt = admin.firestore.FieldValue.serverTimestamp();
        }
      } else if (resolution === "grant_retake") {
        // Unlock exam schedule and grant +1 allowed attempt
        updatePayload["examSchedule.status"] = "scheduled";
        updatePayload.additionalMaxAttempts = admin.firestore.FieldValue.increment(1);

        const gradeHistoryEntry: Record<string, any> = {
          finalScorePercentage: enrollmentData.finalGradePercentage || 0,
          passed: Boolean(enrollmentData.passed),
          feedback: adminNotes || "Free exam retake granted by admin following dispute review",
          gradedBy: adminUid,
          gradedAt: new Date(),
          action: "grant_retake",
        };
        updatePayload.gradeHistory = admin.firestore.FieldValue.arrayUnion(gradeHistoryEntry);
      }

      await enrollmentRef.update(updatePayload);

      // Notify student
      const studentNotifBody =
        resolution === "override"
          ? `Your disputed exam grade was updated to ${overrideScore}%.`
          : resolution === "grant_retake"
          ? "Your exam dispute was reviewed and an extra exam attempt has been granted. You can retake the exam now!"
          : "Your exam grade dispute was reviewed and the original grade was upheld.";

      await sendInAppNotificationAndPush(enrollmentData.userId, {
        title: resolution === "grant_retake" ? "🎉 Exam Retake Granted" : "Exam Dispute Resolved",
        body: studentNotifBody,
        category: "system",
        type: "exam_dispute_resolved",
        link: `/courses/${enrollmentData.courseId}/learn`,
      });

      // Notify provider
      if (enrollmentData.providerId) {
        try {
          await sendInAppNotificationAndPush(enrollmentData.providerId, {
            title: "Course Exam Dispute Resolved",
            body: `Admin resolved exam dispute for ${enrollmentData.userName || "a student"} in "${enrollmentData.courseTitle || "course"}" (${resolution.replace("_", " ")}).`,
            category: "system",
            type: "exam_dispute_resolved",
            link: `/bookings/grade-candidate?enrollmentId=${enrollmentId}`,
          });
        } catch (pErr) {
          logger.error("Failed to notify provider of resolved dispute:", pErr);
        }
      }

      logger.log(`✅ Exam dispute resolved for enrollment ${enrollmentId} (${resolution})`);
      return {success: true, message: "Dispute resolved", certificateId};
    } catch (error: any) {
      logger.error("❌ resolveExamGradeDispute error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error.message || "Failed to resolve dispute");
    }
  }
);

/**
 * Check whether a student's answer to an in-video checkpoint quiz question
 * is correct, without ever shipping the answer key to the client. Safe to
 * reveal correctOptionIndex in the response since this only runs after the
 * student has already committed their answer (used to render post-answer
 * feedback), never before.
 */
export const checkInVideoAnswer = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

    const {courseId, questionId, selectedOptionIndex} = request.data || {};
    if (!courseId || !questionId || selectedOptionIndex === undefined) {
      throw new HttpsError("invalid-argument", "courseId, questionId and selectedOptionIndex are required");
    }

    try {
      const answerKeyDoc = await firestore.collection("courseAnswerKeys").doc(courseId).get();
      let inVideoQuestions = [
        ...(answerKeyDoc.data()?.inVideoQuestions || []),
        ...(answerKeyDoc.data()?.moduleQuizQuestions || [])
      ];

      // Fallback to reading the course document if courseAnswerKeys is missing
      if (inVideoQuestions.length === 0) {
        const courseDoc = await firestore.collection("courses").doc(courseId).get();
        if (courseDoc.exists) {
          const cData = courseDoc.data() || {};
          (cData.modules || []).forEach((m: any) => {
            (m.quizQuestions || []).forEach((q: any) => inVideoQuestions.push(q));
            (m.lessons || []).forEach((l: any) => {
              (l.inVideoQuestions || []).forEach((q: any) => inVideoQuestions.push(q));
            });
          });
        }
      }

      const entry = inVideoQuestions.find((q: any) => q.id === questionId);
      if (!entry) throw new HttpsError("not-found", "Checkpoint question not found");

      const isCorrect = Number(selectedOptionIndex) === Number(entry.correctOptionIndex);
      return {isCorrect, correctOptionIndex: entry.correctOptionIndex};
    } catch (error: any) {
      logger.error("❌ checkInVideoAnswer error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error.message || "Failed to check answer");
    }
  }
);

/**
 * Check student's answers to an End-of-Module Quiz all at once, safely
 * against courseAnswerKeys collection. Returns results map, score percentage,
 * and reveals correctOptionIndex for each question so the student can see
 * the complete answer key after their submission.
 */
export const checkModuleQuizAnswers = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

    const {courseId, answers} = request.data || {}; // answers: Record<string, number>
    if (!courseId || !answers || typeof answers !== "object") {
      throw new HttpsError("invalid-argument", "courseId and answers map are required");
    }

    try {
      const answerKeyDoc = await firestore.collection("courseAnswerKeys").doc(courseId).get();
      const keyData = answerKeyDoc.data() || {};
      let allEntries = [
        ...(keyData.moduleQuizQuestions || []),
        ...(keyData.inVideoQuestions || []),
        ...(keyData.questions || []),
      ];

      // Fallback to reading course document if courseAnswerKeys doesn't exist
      if (allEntries.length === 0) {
        const courseDoc = await firestore.collection("courses").doc(courseId).get();
        if (courseDoc.exists) {
          const cData = courseDoc.data() || {};
          (cData.modules || []).forEach((m: any) => {
            (m.quizQuestions || []).forEach((q: any) => allEntries.push(q));
            (m.lessons || []).forEach((l: any) => {
              (l.inVideoQuestions || []).forEach((q: any) => allEntries.push(q));
            });
          });
          (cData.examConfig?.questions || []).forEach((q: any) => allEntries.push(q));
        }
      }

      const answerMap: Record<string, number> = {};
      allEntries.forEach((entry: any) => {
        if (entry && entry.id !== undefined && entry.correctOptionIndex !== undefined) {
          answerMap[entry.id] = Number(entry.correctOptionIndex);
        }
      });

      const results: Record<string, { isCorrect: boolean; correctOptionIndex: number }> = {};
      let correctCount = 0;
      const questionIds = Object.keys(answers);
      const totalCount = questionIds.length;

      questionIds.forEach((qId) => {
        const studentPick = Number(answers[qId]);
        const correctIndex = answerMap[qId];
        const isCorrect = correctIndex !== undefined && studentPick === correctIndex;
        if (isCorrect) correctCount += 1;
        results[qId] = {
          isCorrect,
          correctOptionIndex: correctIndex ?? -1,
        };
      });

      const scorePercentage = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
      return {
        success: true,
        results,
        scorePercentage,
        totalCount,
        correctCount,
        passed: scorePercentage >= 70,
      };
    } catch (error: any) {
      logger.error("❌ checkModuleQuizAnswers error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error.message || "Failed to check module answers");
    }
  }
);

/* logic for field expert */


// =============================================================================
// 📋 FIELD EXPERT MATCHMAKING
// ─────────────────────────────────────────────────────────────────────────────
//  consultationRequests.status:
//    "pending" → "accepted" → "confirmed" | "no_experts_available" | "cancelled"
//
//  consultationRequests.paymentStatus:
//    "unpaid" → "paid"
//
//  Collection: consultationRequests/{requestId}
//  Sub-collection: users/{expertId}/incomingConsultations/{requestId}
// =============================================================================

// =============================================================================
// 🔧 HELPERS (reuse pattern from service matchmaking)
// =============================================================================

/**
 * Check whether a field expert's expertise list covers the requested category.
 * @param {string} requestedCategory The requested consultation category.
 * @param {any[]} expertExpertise The field expert's expertise array.
 * @return {boolean} True if the expert covers the requested category.
 */
function checkExpertiseMatch(
  requestedCategory: string,
  expertExpertise: any[]
): boolean {
  if (!requestedCategory || !expertExpertise?.length) return false;
  return expertExpertise.some(
    (e: any) =>
      (e.name || "").toLowerCase() === requestedCategory.toLowerCase() ||
            (e.id || "") === requestedCategory
  );
}

/**
 * Send an FCM push notification for a field-expert consultation event.
 * Field-expert-flow twin of sendPushNotification, taking an explicit
 * Firestore handle rather than closing over the module-level one.
 * @param {admin.firestore.Firestore} firestore The Firestore instance to use.
 * @param {string} userId The recipient user's ID.
 * @param {string} fcmToken The recipient's FCM device token.
 * @param {string} title The notification title.
 * @param {string} body The notification body text.
 * @param {Record<string, string>} data Extra data payload delivered with the notification.
 * @param {string} [channelId] Android notification channel ID.
 * @return {Promise<void>} Resolves once the send attempt completes.
 */
async function sendPushNotificationFieldExpert(
  firestore: admin.firestore.Firestore,
  userId: string,
  fcmToken: string | undefined | null,
  title: string,
  body: string,
  data: Record<string, string>,
  channelId = "booking_updates"
): Promise<void> {
  // 1. Always persist in-app notification first
  await persistInAppNotification(userId, title, body, data);

  // 2. If token present, deliver FCM push
  if (!fcmToken) return;

  try {
    await admin.messaging().send({
      notification: {title, body},
      data,
      token: fcmToken,
      android: {
        priority: "high",
        notification: {sound: "default", priority: "high", channelId},
      },
      apns: {
        payload: {aps: {sound: "default", badge: 1, contentAvailable: true}},
        headers: {"apns-priority": "10"},
      },
    });
    logger.log(`✅ FCM sent to user ${userId}`);
  } catch (error: any) {
    logger.error(`❌ FCM failed for user ${userId}:`, error.message);
    if (
      error.code === "messaging/invalid-registration-token" ||
      error.code === "messaging/registration-token-not-registered"
    ) {
      await firestore.collection("users").doc(userId).update({
        fcmToken: admin.firestore.FieldValue.delete(),
      });
    }
  }
}

// =============================================================================
// FUNCTION 1: Notify nearby field experts when a consultation request is created
//
// Triggered when: consultationRequests/{requestId} is created
//
// Request document fields expected:
//   userId         string
//   userName       string
//   userEmail      string
//   expertiseType  string   — matches expert.expertise[].name or .id
//   preferences    object   — free-form user preferences from modal
//   category       string   — same as expertiseType (for display)
//   createdAt      Timestamp
// =============================================================================
export const notifyNearbyFieldExperts = onDocumentCreated(
  {document: "consultationRequests/{requestId}", region: "us-central1"},
  async (event) => {
    logger.log("🚀 notifyNearbyFieldExperts triggered");
    const snapshot = event.data;
    if (!snapshot) return;

    const request = snapshot.data();
    const requestId = event.params.requestId;
    const firestore = admin.firestore();
    logger.log("request id...", requestId);

    try {
      if (!request.userId || !request.expertiseType) {
        logger.error("❌ Invalid consultation request data — missing userId or expertiseType");
        await firestore.collection("consultationRequests").doc(requestId).update({
          status: "no_experts_available",
          notifiedExpertsCount: 0,
          notificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        return;
      }

      // Only experts in the requested field (expertiseKeys, kept by onFieldExpertIndexed).
      // Nobody indexed yet (before runIndexBackfill) → read every verified expert, as before.
      const verifiedExperts = firestore
        .collection("field-experts")
        .where("verified", "==", true)
        .where("offersConsultation", "==", true);
      const queryKeys = expertiseQueryKeys(request.expertiseType);
      // A query error (e.g. its index still building after a deploy) also falls back.
      let expertsSnapshot = queryKeys.length ?
        await verifiedExperts.where("expertiseKeys", "array-contains-any", queryKeys).get().catch((err) => {
          logger.warn("⚠️ Indexed expert query failed; falling back to all verified experts:", err?.message || err);
          return null;
        }) :
        null;
      if (!expertsSnapshot || expertsSnapshot.empty) {
        logger.log(`🔎 No indexed experts for "${request.expertiseType}"; reading all verified experts`);
        expertsSnapshot = await verifiedExperts.get();
      }

      if (expertsSnapshot.empty) {
        await firestore.collection("consultationRequests").doc(requestId).update({
          notifiedExpertsCount: 0,
          notificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
          status: "no_experts_available",
          paymentStatus: "unpaid",
        });
        return;
      }

      const matchedExpertsList: Array<{
        expert: any;
        expertId: string;
        distance: number | null;
      }> = [];

      const candidates = expertsSnapshot.docs.filter((d) =>
        checkExpertiseMatch(request.expertiseType, d.data().expertise || []) &&
        d.data().isAvailableForConsultations !== false);
      // Online sessions happen over video, so distance doesn't limit who is offered one
      // (BUG-039): every expert in the field gets it, nearest first. In-person sessions keep
      // the 10 km / 15 km radius, and need the expert's location to judge it.
      const isOnline = request.preferences?.sessionType === "online" || request.sessionType === "online";
      // Their locations, in one read instead of one per expert.
      const hasUserLocation = !!(request.userLocation?.latitude && request.userLocation?.longitude);
      const expertUsers = hasUserLocation && candidates.length ?
        new Map((await firestore.getAll(...candidates.map((d) => firestore.collection("users").doc(d.id))))
          .map((u) => [u.id, u.data()])) :
        new Map<string, FirebaseFirestore.DocumentData | undefined>();

      for (const expertDoc of candidates) {
        const expert = expertDoc.data();
        const expertId = expertDoc.id;

        let distance: number | null = null;
        if (hasUserLocation) {
          const expertUserData = expertUsers.get(expertId);
          const expertLoc = expertUserData?.location || expert.location;
          if (expertLoc?.latitude && expertLoc?.longitude) {
            distance = calculateDistance(
              request.userLocation.latitude,
              request.userLocation.longitude,
              expertLoc.latitude,
              expertLoc.longitude
            );
            // Proximity gate: skip experts beyond extended 15km
            if (!isOnline && distance > EXTENDED_SEARCH_RADIUS_KM) continue;
          }
        }

        matchedExpertsList.push({
          expert,
          expertId,
          distance: distance != null ? Math.round(distance * 10) / 10 : null,
        });
      }

      // Sort by proximity when coordinates are available
      matchedExpertsList.sort((a, b) => {
        if (a.distance != null && b.distance != null) return a.distance - b.distance;
        return a.distance == null ? (b.distance == null ? 0 : 1) : -1; // unknown distance last
      });

      const hasLocation = !isOnline && Boolean(request.userLocation?.latitude && request.userLocation?.longitude);
      let selectedExperts = matchedExpertsList;
      let activeRadius = INITIAL_SEARCH_RADIUS_KM;
      let isAutoExpanded = false;

      if (hasLocation) {
        const within10km = matchedExpertsList.filter((e) => e.distance != null && e.distance <= INITIAL_SEARCH_RADIUS_KM);
        const within15km = matchedExpertsList.filter((e) => e.distance != null && e.distance <= EXTENDED_SEARCH_RADIUS_KM);

        if (within10km.length > 0) {
          selectedExperts = within10km;
          activeRadius = INITIAL_SEARCH_RADIUS_KM;
          isAutoExpanded = false;
          logger.log(`🎯 Found ${within10km.length} field expert(s) within ${INITIAL_SEARCH_RADIUS_KM}km`);
        } else if (within15km.length > 0) {
          selectedExperts = within15km;
          activeRadius = EXTENDED_SEARCH_RADIUS_KM;
          isAutoExpanded = true;
          logger.log(`📡 No field expert within ${INITIAL_SEARCH_RADIUS_KM}km. Automatically extending to ${EXTENDED_SEARCH_RADIUS_KM}km (${within15km.length} found)`);
        } else {
          selectedExperts = [];
          activeRadius = EXTENDED_SEARCH_RADIUS_KM;
          isAutoExpanded = true;
          logger.warn(`⚠️ No field experts found within ${EXTENDED_SEARCH_RADIUS_KM}km for request ${requestId}`);
        }
      }

      const notifications: Promise<any>[] = [];
      const expertRequests: Promise<any>[] = [];

      for (const item of selectedExperts) {
        const {expertId, distance} = item;

        // Build incoming consultation entry for expert's sub-collection
        const incomingConsultation = {
          requestId,
          expertId,
          userId: request.userId,
          userName: request.userName || "",
          userEmail: request.userEmail || "",
          userProfileImage: request.userProfileImage || "",
          expertiseType: request.expertiseType,
          category: request.category || request.expertiseType,
          distance: distance ?? null,
          userLocation: request.userLocation || null,
          preferences: request.preferences || {},
          additionalNotes: request.additionalNotes || "",
          status: "pending",
          paymentStatus: "unpaid",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          expiresAt: admin.firestore.Timestamp.fromDate(
            new Date(Date.now() + MATCH_WINDOW_MS)
          ),
        };

        expertRequests.push(
          firestore
            .collection("users")
            .doc(expertId)
            .collection("incomingConsultations")
            .doc(requestId)
            .set(incomingConsultation)
        );

        // (The request used to be copied into field-experts.pendingConsultationRequests
        // too. Nothing read it, and that doc is public, so it's no longer written.)

        const expertUserDoc = await firestore.collection("users").doc(expertId).get();
        const expertUserData = expertUserDoc.data();

        if (expertUserData?.notificationsEnabled !== false) {
          notifications.push(
            sendInAppNotificationAndPush(
              expertId,
              {
                title: "🔔 New Consultation Request!",
                body: `${request.userName || "Someone"} is looking for a ${request.expertiseType} expert${distance ? ` (${distance}km away)` : ""}.`,
                category: "consultation",
                type: "consultation_request",
                link: "/field-experts/consultations?tab=incoming",
                data: {
                  requestId,
                  type: "consultation_request",
                  userId: request.userId,
                  userName: request.userName || "",
                  expertiseType: request.expertiseType,
                  click_action: "OPEN_CONSULTATION_REQUEST",
                },
                channelId: "consultation_requests",
              }
            )
          );
        }
      }

      await Promise.all([...notifications, ...expertRequests]);

      await firestore.collection("consultationRequests").doc(requestId).update({
        searchRadius: activeRadius,
        searchExpanded: isAutoExpanded,
        ...(isAutoExpanded ? {expandedAt: admin.firestore.FieldValue.serverTimestamp()} : {}),
        notifiedExpertsCount: selectedExperts.length,
        notificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
        status: selectedExperts.length > 0 ? "pending" : "no_experts_available",
        paymentStatus: "unpaid",
      });

      logger.log(
        `✅ notifyNearbyFieldExperts: notified ${selectedExperts.length} experts for request ${requestId}`
      );
    } catch (error) {
      logger.error("❌ notifyNearbyFieldExperts error:", error);
      await firestore.collection("consultationRequests").doc(requestId).update({
        status: "error",
        errorMessage: error instanceof Error ? error.message : "Unknown error",
        errorAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      throw error;
    }
  }
);

// =============================================================================
// FUNCTION 2: Notify user when a field expert accepts the consultation request
//
// Triggered when: users/{expertId}/incomingConsultations/{requestId} is updated
//   and status changes from "pending" → "accepted"
//
// On acceptance:
//   1. Updates consultationRequests → status: "accepted", acceptedBy: expertId
//   2. Sends FCM to user with expert details
//   3. Expires other pending experts for the same request
// =============================================================================
export const notifyUserOnExpertAcceptance = onDocumentUpdated(
  {document: "users/{expertId}/incomingConsultations/{requestId}", region: "us-central1"},
  async (event) => {
    const beforeData = event.data?.before.data();
    const afterData = event.data?.after.data();
    if (!beforeData || !afterData) return;

    const {expertId, requestId} = event.params;
    if (beforeData.status !== "pending" || afterData.status !== "accepted") return;

    const firestore = admin.firestore();

    try {
      // Fetch expert profile from field-experts collection
      const [expertDoc, userDoc] = await Promise.all([
        firestore.collection("field-experts").doc(expertId).get(),
        firestore.collection("users").doc(afterData.userId).get(),
      ]);

      const expertData = expertDoc.data();
      const userData = userDoc.data();
      if (!expertData || !userData) return;

      // Also fetch their users doc for name fallback
      const expertUserDoc = await firestore.collection("users").doc(expertId).get();
      const expertUserData = expertUserDoc.data();

      const expertName =
                expertData.userName ||
                (expertUserData ?
                  `${expertUserData.firstName || ""} ${expertUserData.lastName || ""}`.trim() :
                  "") ||
                "An expert";

      // Claim the request only if it is STILL pending. A transaction blocks a
      // late acceptance from resurrecting a request that another expert already
      // took, or that already became no_experts_available / cancelled / confirmed
      // (spec 0004 invariant). Stamps acceptedAt + paymentReminderCount for the
      // payment-timeout cron.
      const requestRef = firestore.collection("consultationRequests").doc(requestId);
      const claimed = await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(requestRef);
        if (!snap.exists || snap.data()!.status !== "pending") return false;
        tx.update(requestRef, {
          status: "accepted",
          paymentStatus: "unpaid",
          acceptedBy: expertId,
          acceptedByName: expertName,
          acceptedByEmail: expertData.email || expertUserData?.email || "",
          acceptedByPhone: expertData.phoneNumber || expertUserData?.phoneNumber || "",
          acceptedByProfileImage: expertData.profileImage || expertUserData?.profileImage || "",
          acceptedByRating: expertData.rating || 0,
          acceptedByBio: expertData.bio || "",
          acceptedByEducation: expertData.education || "",
          acceptedByExpertise: expertData.expertise || [],
          acceptedByCourses: expertData.courses || [],
          acceptedByConsultations: expertData.consultations || [],
          acceptedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          paymentReminderCount: 0,
          paymentReminderSent: false,
          paymentReminderSentAt: null,
        });
        return true;
      });

      if (!claimed) {
        // The request was already resolved; this expert accepted too late.
        // Expire their incoming doc and stop — don't notify the user.
        await event.data!.after.ref.update({
          status: "expired",
          expiredReason: "This request was already handled.",
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }).catch(() => undefined);
        logger.log(`⏭️ Late acceptance for ${requestId} by ${expertId} ignored (already resolved).`);
        return;
      }

      // Notify the user
      await sendInAppNotificationAndPush(afterData.userId, {
        title: "✅ Expert Found!",
        body: `${expertName} accepted your consultation request! View their profile and book.`,
        category: "consultation",
        type: "consultation_accepted",
        link: `/field-experts/match-result/${requestId}`,
        data: {
          requestId,
          expertId,
          expertName,
          type: "consultation_accepted",
          click_action: "OPEN_EXPERT_PROFILE",
        },
      }).catch((e) => logger.warn("Consultation acceptance notification error:", e));

      // Expire all other pending expert requests for this same requestId
      const otherPendingSnapshot = await firestore
        .collectionGroup("incomingConsultations")
        .where("requestId", "==", requestId)
        .where("status", "==", "pending")
        .get();

      const expirePromises = otherPendingSnapshot.docs
        .filter((doc) => doc.ref.parent.parent?.id !== expertId)
        .map((doc) =>
          doc.ref.update({
            status: "expired",
            expiredReason: "Another expert accepted this request",
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          })
        );

      await Promise.all(expirePromises);

      logger.log(
        `✅ notifyUserOnExpertAcceptance: expert ${expertId} accepted request ${requestId}`
      );
    } catch (error) {
      logger.error("❌ notifyUserOnExpertAcceptance error:", error);
      throw error;
    }
  }
);

// =============================================================================
// FUNCTION 3: Create a consultation request (callable from client)
//
// Called by the frontend modal when user submits their preferences.
// Creates the consultationRequests/{requestId} document which triggers
// Function 1 above automatically via Firestore trigger.
//
// Input (request.data):
//   userName       string
//   userEmail      string
//   expertiseType  string   — the category/field they need (e.g. "Hairstyle")
//   preferences    object   — answers from modal (budget, goals, etc.)
//   additionalNotes string  (optional)
//
// Returns:
//   { success: true, requestId: string }
// =============================================================================
export const createConsultationRequest = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      if (!request.auth) throw new Error("User must be authenticated");

      const userId = request.auth.uid;
      const {fieldId, userName, userEmail, expertiseType, preferences, additionalNotes, userProfileImage, idempotency_key} =
                request.data;

      // Check idempotency: if this is a duplicate offline sync call, return cached result
      const {isDuplicate, cachedResult} = await checkIdempotency(idempotency_key, request.data);
      if (isDuplicate) {
        logger.log(`[idempotency] Returning cached result for createConsultationRequest: ${idempotency_key}`);
        return cachedResult;
      }

      if (!expertiseType) throw new Error("expertiseType is required");
      if (!fieldId) throw new Error("fieldId is required");

      // Hours drive the price, so validate them server side (AC-1). The
      // client bounds the input too, but never trust it.
      const hours = Number(preferences?.hours);
      if (!Number.isFinite(hours) || hours < MIN_HOURS || hours > MAX_HOURS) {
        throw new Error(`Hours must be between ${MIN_HOURS} and ${MAX_HOURS}.`);
      }

      const sessionType = preferences?.sessionType === "online" ? "online" : "physical";

      const firestore = admin.firestore();

      // Resolve the field's system hourly rate; fall back to the default when
      // the field has none authored yet (AC-3). Price is never client set.
      const fieldDoc = await firestore.collection("services-catalog").doc(fieldId).get();
      const ratePerHour =
                typeof fieldDoc.data()?.consultationRatePerHour === "number" ?
                    fieldDoc.data()!.consultationRatePerHour :
                  DEFAULT_CONSULTATION_RATE;

      // Snapshot the quote once, at create time. quotedAmount is authoritative
      // for payment; nothing downstream recomputes or re-rounds it.
      const isPhysical = sessionType === "physical";
      const {quotedSubtotal, quotedVat, maintenanceFee, transportFee, quotedAmount} = computeConsultationQuote(hours, ratePerHour, isPhysical);

      const requestRef = firestore.collection("consultationRequests").doc();
      const requestId = requestRef.id;

      // Resolve user location (from client payload or user profile with Abuja fallback)
      let resolvedLocation: { latitude: number; longitude: number; address: string } | null = null;
      if (
        request.data?.userLocation &&
        typeof Number(request.data.userLocation.latitude) === "number" &&
        !isNaN(Number(request.data.userLocation.latitude)) &&
        typeof Number(request.data.userLocation.longitude) === "number" &&
        !isNaN(Number(request.data.userLocation.longitude))
      ) {
        resolvedLocation = {
          latitude: Number(request.data.userLocation.latitude),
          longitude: Number(request.data.userLocation.longitude),
          address: request.data.userLocation.address || "",
        };
      }

      if (!resolvedLocation) {
        const userDoc = await firestore.collection("users").doc(userId).get();
        const uData = userDoc.data();
        const uLoc = uData?.location || uData?.coordinates;
        const lat = uLoc?.latitude ?? uData?.latitude ?? uData?.lat;
        const lng = uLoc?.longitude ?? uData?.longitude ?? uData?.lng;
        if (
          typeof Number(lat) === "number" &&
          !isNaN(Number(lat)) &&
          typeof Number(lng) === "number" &&
          !isNaN(Number(lng))
        ) {
          resolvedLocation = {
            latitude: Number(lat),
            longitude: Number(lng),
            address: uLoc?.address || uData?.address || "Abuja, FCT, Nigeria",
          };
        } else {
          // Nigeria fallback: Abuja coordinates
          resolvedLocation = {
            latitude: 9.0765,
            longitude: 7.3986,
            address: uData?.address || "Abuja, FCT, Nigeria",
          };
        }
      }

      await requestRef.set({
        requestId,
        userId,
        fieldId,
        userName: userName || "",
        userEmail: userEmail || "",
        userProfileImage: userProfileImage || "",
        expertiseType,
        category: expertiseType,
        userLocation: resolvedLocation,
        searchRadius: INITIAL_SEARCH_RADIUS_KM,
        searchExpanded: false,
        preferences: {
          reason: preferences?.reason || "",
          experience: preferences?.experience || "",
          hours,
          sessionType,
        },
        ratePerHour,
        quotedSubtotal,
        quotedVat,
        maintenanceFee: maintenanceFee || 0,
        transportFee: transportFee || 0,
        quotedAmount,
        additionalNotes: additionalNotes || "",
        status: "pending",
        paymentStatus: "unpaid",
        notifiedExpertsCount: 0,
        acceptedBy: null,
        paymentReminderSent: false,
        noExpertsNotificationSent: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      logger.log(`✅ Consultation request created: ${requestId} by user ${userId}`);

      const result = {success: true, requestId};
      await storeIdempotencyResult(idempotency_key, result);
      return result;
    } catch (error: any) {
      logger.error("❌ createConsultationRequest error:", error);
      throw new Error(error.message || "Failed to create consultation request");
    }
  }
);

// =============================================================================
// FUNCTION 4: Poll / get matched expert details (callable from client)
//
// The frontend polls this after creating a request to check if an expert
// has been matched. Returns full expert profile once accepted.
//
// Input:
//   requestId  string
//
// Returns (pending):
//   { status: "pending", requestId }
//
// Returns (accepted):
//   {
//     status: "accepted",
//     requestId,
//     expertId,
//     expertName, expertEmail, expertPhone, expertProfileImage,
//     expertRating, expertBio, expertEducation,
//     expertExpertise[], expertCourses[], expertConsultations[]
//   }
//
// Returns (no_experts_available):
//   { status: "no_experts_available", requestId }
// =============================================================================
export const getConsultationMatchStatus = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      if (!request.auth) throw new Error("User must be authenticated");

      const {requestId} = request.data;
      if (!requestId) throw new Error("requestId is required");

      const firestore = admin.firestore();

      const requestDoc = await firestore
        .collection("consultationRequests")
        .doc(requestId)
        .get();

      if (!requestDoc.exists) throw new Error("Consultation request not found");

      const data = requestDoc.data()!;

      if (data.userId !== request.auth.uid) {
        throw new Error("You are not authorized to view this consultation request.");
      }

      if (data.status === "pending" || data.status === "no_experts_available" || data.status === "error") {
        return {status: data.status, requestId};
      }

      if (data.status === "accepted" && data.acceptedBy) {
        return {
          status: "accepted",
          requestId,
          expertId: data.acceptedBy,
          expertName: data.acceptedByName || "",
          expertEmail: data.acceptedByEmail || "",
          expertPhone: data.acceptedByPhone || "",
          expertProfileImage: data.acceptedByProfileImage || "",
          expertRating: data.acceptedByRating || 0,
          expertBio: data.acceptedByBio || "",
          expertEducation: data.acceptedByEducation || "",
          expertExpertise: data.acceptedByExpertise || [],
          expertCourses: data.acceptedByCourses || [],
          expertConsultations: data.acceptedByConsultations || [],
        };
      }

      return {status: data.status, requestId};
    } catch (error: any) {
      logger.error("❌ getConsultationMatchStatus error:", error);
      throw new Error(error.message || "Failed to get match status");
    }
  }
);

// =============================================================================
// Cancel a consultation request on demand (callable). Only the requesting user
// may cancel, and only before payment — once paid it becomes an order and this
// endpoint no longer applies (contact support / dispute flow instead). Mirrors
// the release-the-expert step from enforceConsultationPaymentTimeout's cancel
// branch so a stale "accepted" card doesn't linger in the expert's queue.
// =============================================================================
export const cancelConsultationRequest = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const {requestId} = request.data || {};
      if (!requestId) throw new HttpsError("invalid-argument", "requestId is required");

      const requestRef = firestore.collection("consultationRequests").doc(requestId);
      const snap = await requestRef.get();
      if (!snap.exists) throw new HttpsError("not-found", "Consultation request not found");
      const data = snap.data()!;

      if (data.userId !== request.auth.uid) {
        throw new HttpsError("permission-denied", "You can only cancel your own consultation request.");
      }
      if (data.paymentStatus === "paid") {
        throw new HttpsError("failed-precondition", "This consultation has already been paid for — contact support to cancel.");
      }
      if (!["pending", "accepted"].includes(data.status)) {
        throw new HttpsError("failed-precondition", `This request can no longer be cancelled (status: ${data.status}).`);
      }

      // Re-checked in a transaction: a payment confirming at the same moment wins, instead
      // of the request being marked cancelled on top of a paid booking.
      await firestore.runTransaction(async (t) => {
        const fresh = (await t.get(requestRef)).data() || {};
        if (fresh.paymentStatus === "paid" || !["pending", "accepted"].includes(fresh.status)) {
          throw new HttpsError("failed-precondition", "This consultation was just paid for or changed, so it can't be cancelled here. Contact support if you need to cancel.");
        }
        t.update(requestRef, {
          "status": "cancelled",
          "cancelledReason": "Cancelled by user",
          "cancelledAt": admin.firestore.FieldValue.serverTimestamp(),
          "updatedAt": admin.firestore.FieldValue.serverTimestamp(),
        });
      });

      // Release the expert's queue entry, mirroring the payment-timeout path.
      if (data.acceptedBy) {
        const expertIncomingRef = firestore.collection("users").doc(data.acceptedBy)
          .collection("incomingConsultations").doc(requestId);
        await expertIncomingRef.update({
          "status": "cancelled",
          "cancelledReason": "User cancelled the request",
          "updatedAt": admin.firestore.FieldValue.serverTimestamp(),
        }).catch(() => undefined);
        // The expert accepted it, so they're waiting on payment: tell them it's off.
        await sendInAppNotificationAndPush(String(data.acceptedBy), {
          title: "Consultation request cancelled",
          body: `The client cancelled their ${data.expertiseType || "consultation"} request before paying. You're free for other requests.`,
          category: "consultation",
          type: "consultation_request_cancelled",
          link: "/field-experts/consultations?tab=incoming",
          data: {type: "consultation_request_cancelled", requestId: String(requestId)},
        }).catch((e) => logger.warn("Consultation cancel notification error:", e));
      }

      logger.log(`✅ Consultation request ${requestId} cancelled by user ${request.auth.uid}`);
      return {success: true};
    } catch (error: any) {
      logger.error("❌ cancelConsultationRequest error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error.message || "Failed to cancel consultation request");
    }
  }
);

export const notifyUserNoFieldExperts = onSchedule(
  {schedule: "every 1 minutes", region: "us-central1", timeZone: "Africa/Lagos"},
  async () => {
    // Sweep requests whose accept window (the same MATCH_WINDOW_MS the incoming
    // docs expire on) has passed with nobody accepting.
    const windowAgo = admin.firestore.Timestamp.fromMillis(
      Date.now() - MATCH_WINDOW_MS
    );

    try {
      const snapshot = await firestore
        .collection("consultationRequests")
        .where("status", "==", "pending")
        .where("noExpertsNotificationSent", "==", false)
        .where("notificationSentAt", "<=", windowAgo)
        .get();

      if (snapshot.empty) {
        logger.log("notifyUserNoFieldExperts: no eligible requests.");
        return;
      }

      const tasks = snapshot.docs.map(async (doc) => {
        const data = doc.data();
        const requestId = doc.id;

        // Double-check in case Firestore index returns a stale read
        if (data.noExpertsNotificationSent === true) return;

        // Check if any expert has already accepted
        const acceptedSnapshot = await firestore
          .collectionGroup("incomingConsultations")
          .where("requestId", "==", requestId)
          .where("status", "==", "accepted")
          .limit(1)
          .get();

        if (!acceptedSnapshot.empty) return;

        // No one accepted — notify the user
        await sendInAppNotificationAndPush(data.userId, {
          title: "⏰ No Expert Available",
          body: "No field experts are currently available for your consultation request. Please try again later.",
          category: "consultation",
          type: "no_experts_available",
          link: "/field-experts",
          data: {
            requestId,
            type: "no_experts_available",
            click_action: "OPEN_CONSULTATION_REQUEST",
          },
        }).catch((e) => logger.warn("No experts available notification error:", e));

        await doc.ref.update({
          noExpertsNotificationSent: true,
          status: "no_experts_available",
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        logger.log(
          `✅ notifyUserNoFieldExperts: notified user ${data.userId} for request ${requestId}`
        );
      });

      await Promise.allSettled(tasks);
    } catch (error) {
      logger.error("❌ notifyUserNoFieldExperts error:", error);
    }
  }
);

// =============================================================================
// Consultation payment timeout — parity with the service enforcePaymentTimeout.
// After an expert accepts, the user has TIMING.PAYMENT_EXPIRY_AFTER_MS to pay.
// Two reminders, then cancel the request and release the expert, notifying both.
// =============================================================================
export const enforceConsultationPaymentTimeout = onSchedule(
  {schedule: TIMING.SCHEDULER_PAYMENT, region: "us-central1", timeZone: "Africa/Lagos"},
  async () => {
    const now = Date.now();

    const firstMilestone = admin.firestore.Timestamp.fromMillis(now - TIMING.PAYMENT_REMINDER_1_AFTER_MS);
    const snapshot = await firestore
      .collection("consultationRequests")
      .where("status", "==", "accepted")
      .where("paymentStatus", "==", "unpaid")
      .where("acceptedAt", "<=", firstMilestone)
      .get();

    for (const doc of snapshot.docs) {
      const data = doc.data();
      const requestId = doc.id;

      const acceptedAtMs = data.acceptedAt?.toMillis?.();
      if (typeof acceptedAtMs !== "number") continue;
      const elapsed = now - acceptedAtMs;

      const count = typeof data.paymentReminderCount === "number" ?
        data.paymentReminderCount :
        (data.paymentReminderSent === true ? 1 : 0);

      // Cancel at expiry: release the expert, notify both sides.
      if (elapsed >= TIMING.PAYMENT_EXPIRY_AFTER_MS) {
        await doc.ref.update({
          status: "cancelled",
          paymentStatus: "unpaid",
          cancelledReason: "Payment not completed within time limit",
          cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        // Release the expert's incoming doc so it leaves their active queue.
        if (data.acceptedBy) {
          await firestore.collection("users").doc(data.acceptedBy)
            .collection("incomingConsultations").doc(requestId)
            .update({
              status: "cancelled",
              cancelledReason: "User did not complete payment",
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            })
            .catch(() => undefined);
        }

        const userDoc = await firestore.collection("users").doc(data.userId).get();
        const userData = userDoc.data();
        if (userData?.fcmToken) {
          await sendPushNotificationFieldExpert(
            firestore, data.userId, userData.fcmToken,
            "❌ Consultation Cancelled",
            "Your consultation was cancelled because payment was not completed in time.",
            {requestId, type: "consultation_cancelled_no_payment", click_action: "OPEN_HOME"}
          );
        }

        if (data.acceptedBy) {
          const expertUserDoc = await firestore.collection("users").doc(data.acceptedBy).get();
          const expertUserData = expertUserDoc.data();
          if (expertUserData?.fcmToken) {
            await sendPushNotificationFieldExpert(
              firestore, data.acceptedBy, expertUserData.fcmToken,
              "❌ Consultation Cancelled",
              "A consultation was cancelled because the client did not complete payment.",
              {requestId, type: "consultation_cancelled_no_payment", click_action: "OPEN_HOME"}
            );
          }
        }
        continue;
      }

      // Second reminder.
      if (elapsed >= TIMING.PAYMENT_REMINDER_2_AFTER_MS && count < 2) {
        await sendConsultationPaymentReminder(data.userId, requestId, TIMING.PAYMENT_REMINDER_2_TEXT);
        await doc.ref.update({
          paymentReminderCount: 2,
          paymentReminderSent: true,
          paymentReminderSentAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        continue;
      }

      // First reminder.
      if (elapsed >= TIMING.PAYMENT_REMINDER_1_AFTER_MS && count < 1) {
        await sendConsultationPaymentReminder(data.userId, requestId, TIMING.PAYMENT_REMINDER_1_TEXT);
        await doc.ref.update({
          paymentReminderCount: 1,
          paymentReminderSent: true,
          paymentReminderSentAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        continue;
      }
    }
  }
);

/**
 * Send one payment reminder push to the user, telling them how long they
 * have left to pay for their consultation.
 * @param {string} userId The recipient user's ID.
 * @param {string} requestId The consultation request ID.
 * @param {string} remainingText Human-readable time remaining (e.g. "2 minutes").
 * @return {Promise<void>} Resolves once the reminder has been dispatched.
 */
async function sendConsultationPaymentReminder(userId: string, requestId: string, remainingText: string): Promise<void> {
  const userDoc = await firestore.collection("users").doc(userId).get();
  const userData = userDoc.data();
  if (!userData?.fcmToken) return;
  await sendPushNotificationFieldExpert(
    firestore, userId, userData.fcmToken,
    "⏰ Payment Reminder",
    `Complete your consultation payment — you have ${remainingText} left or it will be cancelled.`,
    {requestId, type: "consultation_payment_reminder", click_action: "OPEN_PAYMENT"}
  );
}

// =============================================================================
// Advance a physical consultation's session status (callable). Online
// consultations have no equivalent — there's nothing to "arrive at" or "start"
// beyond joining the Stream call, so review eligibility for them stays purely
// time-based (see submitConsultationReview below). Physical sessions get a
// small provider-only state machine, mirroring updateOrderStatus's shape but
// scaled down: no live-location "en route" leg (this is a scheduled meeting,
// not an on-demand dispatch) and no client approve/dispute step (the review
// is the client's feedback mechanism; payment is already collected upfront).
//
// Reuses the existing "service_started"/"completed" orderStatus vocabulary
// (already valid Order.orderStatus values from the service flow) so the
// StatusBadge component and the provider's consultation table column render
// these states with the correct colors with no changes needed there.
// =============================================================================
export const updateConsultationSessionStatus = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const callerId = request.auth.uid;

      const {orderId, newStatus, startOtp} = request.data || {};
      if (!orderId || !newStatus) throw new HttpsError("invalid-argument", "orderId and newStatus are required");

      const VALID_STATUSES = ["provider_en_route", "service_started", "completed"];
      if (!VALID_STATUSES.includes(newStatus)) {
        throw new HttpsError("invalid-argument", `Invalid status: ${newStatus}. Valid: ${VALID_STATUSES.join(", ")}`);
      }

      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found");
      const order = orderSnap.data()!;

      if (order.orderType !== "consultation") {
        throw new HttpsError("failed-precondition", "This order is not a consultation");
      }
      const isPhysical = order.sessionType === "physical";
      if (!isPhysical && newStatus === "provider_en_route") {
        throw new HttpsError("failed-precondition", "En-route status only applies to physical consultations");
      }

      const providerId = order.expertId || order.providerId;
      if (providerId !== callerId) {
        throw new HttpsError("permission-denied", "Unauthorized: only the assigned expert can update this session");
      }

      const currentStatus = order.orderStatus;
      const VALID_TRANSITIONS: Record<string, string[]> = {
        upcoming: ["provider_en_route", "service_started"],
        confirmed: ["provider_en_route", "service_started"],
        provider_en_route: ["service_started"],
        service_started: ["completed"],
      };
      const allowedNext = VALID_TRANSITIONS[currentStatus] || [];
      if (!allowedNext.includes(newStatus)) {
        throw new HttpsError("failed-precondition", `Invalid transition: ${currentStatus} → ${newStatus}`);
      }

      // "On my way" only in the hours before the session. Once en route, a client who cancels
      // pays the expert a transport allowance, so setting it days early charged them for a
      // trip that hadn't started.
      if (newStatus === "provider_en_route") {
        const startInstant = toWatInstant(order.preferredDate || "", order.preferredTime || "");
        if (startInstant && Date.now() < startInstant.getTime() - EN_ROUTE_EARLIEST_HOURS * 3600 * 1000) {
          throw new HttpsError("failed-precondition", `You can set off from ${EN_ROUTE_EARLIEST_HOURS} hours before the session.`);
        }
      }

      let startOtpWasVerified = false;
      let providerArrivedLate = false;
      let lateMinutes = 0;

      // Start-time gate & Doorstep Code verification
      if (newStatus === "service_started") {
        const startInstant = toWatInstant(order.preferredDate || "", order.preferredTime || "");
        if (startInstant) {
          const earliestMs = startInstant.getTime() - CALL_JOIN_EARLY_GRACE_MIN * 60 * 1000;
          if (Date.now() < earliestMs) {
            throw new HttpsError("failed-precondition", "Too early: this session cannot be started before its scheduled time.");
          }

          // Check if provider arrived 15+ minutes late
          const scheduledStartMs = startInstant.getTime();
          const nowMs = Date.now();
          if (nowMs >= scheduledStartMs + 15 * 60 * 1000) {
            providerArrivedLate = true;
            lateMinutes = Math.round((nowMs - scheduledStartMs) / (60 * 1000));
          }
        }

        // Verify Doorstep Start Code from orderSecrets or order (physical consultations only)
        if (isPhysical) {
          const secretRef = firestore.collection("orderSecrets").doc(orderId);
          const secretSnap = await secretRef.get();
          if (secretSnap.exists) {
            const secretData = secretSnap.data()!;
            const attempts = Number(secretData.startOtpAttempts) || 0;
            if (attempts >= START_OTP_MAX_ATTEMPTS) {
              throw new HttpsError("resource-exhausted", "Too many incorrect doorstep code attempts. Please contact support.");
            }
            const cleanProvided = String(startOtp || "").trim();
            if (!cleanProvided || cleanProvided !== String(secretData.startOtp).trim()) {
              await secretRef.update({startOtpAttempts: admin.firestore.FieldValue.increment(1)});
              throw new HttpsError("invalid-argument", "Invalid Doorstep Code: Please ask the client for the 6-digit code displayed on their screen.");
            }
            await secretRef.delete();
            startOtpWasVerified = true;
          } else if (order.startOtp) {
            const cleanProvided = String(startOtp || "").trim();
            if (!cleanProvided || cleanProvided !== String(order.startOtp).trim()) {
              throw new HttpsError("invalid-argument", "Invalid Doorstep Code: Please ask the client for the 6-digit code displayed on their screen.");
            }
            startOtpWasVerified = true;
          }
        }
      }

      const orderUpdates: Record<string, any> = {
        orderStatus: newStatus,
        status: newStatus,
        [`statusHistory.${newStatus}`]: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      if (newStatus === "service_started") {
        if (startOtpWasVerified) {
          orderUpdates.startOtpVerified = true;
          orderUpdates.startOtpVerifiedAt = admin.firestore.FieldValue.serverTimestamp();
        }
        if (providerArrivedLate) {
          orderUpdates.providerArrivedLate = true;
          orderUpdates.lateMinutes = lateMinutes;
          orderUpdates.extensionChoicePending = true;
          orderUpdates.extensionAccepted = null;
        } else {
          orderUpdates.providerArrivedLate = false;
          orderUpdates.lateMinutes = 0;
          orderUpdates.extensionChoicePending = false;
        }

        // Mirror onto consultationSessions
        await firestore.collection("consultationSessions").doc(orderId).set({
          orderId,
          sessionType: order.sessionType || (isPhysical ? "physical" : "online"),
          sessionState: "in_progress",
          startedAt: admin.firestore.FieldValue.serverTimestamp(),
          providerArrivedLate,
          providerLateMinutes: lateMinutes,
          extensionChoicePending: providerArrivedLate,
          extensionAccepted: providerArrivedLate ? null : true,
          userId: order.userId,
          expertId: providerId,
          providerId,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, {merge: true});
      }

      await orderRef.update(orderUpdates);

      // If completing, resolve escrow funds immediately based on late policy
      if (newStatus === "completed") {
        try {
          const freshOrderSnap = await orderRef.get();
          const freshOrder = freshOrderSnap.data()!;
          const freshSessionSnap = await firestore.collection("consultationSessions").doc(orderId).get();
          const freshSession = freshSessionSnap.data() || {};

          if (!freshOrder.escrowSettled && !freshOrder.escrowRefunded) {
            const wasLate = Boolean(freshOrder.providerArrivedLate || freshSession.providerArrivedLate);
            const extDeclined = freshOrder.extensionAccepted === false || freshSession.extensionAccepted === false;

            if (wasLate && extDeclined) {
              const totalAmount = Number(freshOrder.totalAmount) || 0;
              const pricing = freshOrder.pricing || {};
              const lateMin = Math.max(Number(freshOrder.lateMinutes || freshSession.providerLateMinutes) || 15, 15);
              const clientRefund = consultationLateRefund(freshOrder); // 25% of the session, not transport (BUG-056)
              const commRate = typeof pricing.platformCommissionRate === "number" && pricing.platformCommissionRate > 0
                ? pricing.platformCommissionRate
                : CONSULTATION_LATE_EXPERT_FEE_RATE;
              // The expert is paid for the 75% of the fee left after the refund, at the late rate, plus
              // transport. Never VAT: the platform keeps the rest and records the VAT on it in full.
              const providerPayout = consultationExpertPayout(freshOrder, 0.75, 1 - commRate);
              const platformFee = Math.max(0, totalAmount - clientRefund - providerPayout);

              await processConsultationAutoResolution(orderRef, freshOrder, {
                orderStatus: "completed",
                subStatus: "provider_late_25_refund",
                clientRefund,
                providerPayout,
                platformFee,
                reason: "provider_late_25_refund",
                note: `Expert arrived ${lateMin}m late (extension declined). 25% (₦${clientRefund.toLocaleString("en-NG")}) refunded to client; remaining net balance (₦${providerPayout.toLocaleString("en-NG")}) released to provider.`,
              });
            } else {
              const totalAmount = Number(freshOrder.totalAmount) || 0;
              const pricing = freshOrder.pricing || {};
              let providerPayout = Number(pricing.providerTotalPayout);
              if (isNaN(providerPayout) || providerPayout <= 0) {
                providerPayout = consultationExpertPayout(freshOrder);
              }
              const platformFee = Math.max(0, totalAmount - providerPayout);

              await processConsultationAutoResolution(orderRef, freshOrder, {
                orderStatus: "completed",
                subStatus: "consultation_completed",
                clientRefund: 0,
                providerPayout,
                platformFee,
                reason: "consultation_completed",
                note: "Physical consultation marked complete by expert. Payout safely released to provider.",
              });
            }
          }
        } catch (settleErr) {
          logger.error("⚠️ Failed to settle physical consultation upon completion:", settleErr);
        }
      }

      const statusMessages: Record<string, { title: string; body: string }> = {
        provider_en_route: {
          title: "🚗 Expert On The Way!",
          body: `${order.expertName || order.providerName || "Your expert"} is on the way to your meetup location.`,
        },
        service_started: {
          title: providerArrivedLate ? "⚠️ Expert Arrived (Late Arrival)" : "📍 Session Started",
          body: providerArrivedLate
            ? `${order.expertName || order.providerName || "Your expert"} arrived ${lateMinutes} minutes late. You can extend your session or claim a 25% refund.`
            : `${order.expertName || order.providerName || "Your expert"} has arrived and started your consultation.`,
        },
        completed: {
          title: "✅ Session Completed",
          body: `${order.expertName || order.providerName || "Your expert"} marked your consultation complete. You can now leave a review.`,
        },
      };

      const userDoc = await firestore.collection("users").doc(order.userId).get();
      const userToken = userDoc.data()?.fcmToken;
      if (userToken && statusMessages[newStatus]) {
        await sendPushNotificationFieldExpert(
          firestore, order.userId, userToken,
          statusMessages[newStatus].title,
          statusMessages[newStatus].body,
          {orderId, type: "consultation_status_update", newStatus, click_action: "OPEN_CONSULTATION_DETAILS"}
        );
      }

      logger.log(`✅ Consultation order ${orderId} → ${newStatus} by ${callerId} (late: ${providerArrivedLate})`);
      return {success: true, orderId, newStatus, providerArrivedLate, lateMinutes};
    } catch (error: any) {
      logger.error("❌ updateConsultationSessionStatus error:", error);
      if (error instanceof HttpsError) {
        throw error;
      }
      throw new HttpsError("internal", error.message || "Failed to update session status");
    }
  }
);

// =============================================================================
// Submit a consultation review (callable). The order's client may rate the
// expert once, after either the session end time has passed OR (for physical
// sessions) the expert marked it completed — whichever comes first (AC-10).
// Writes consultationReviews/{orderId}, stamps the order, and aggregates the
// expert's running rating in a transaction. Backend-only writes keep ratings
// unforgeable.
// =============================================================================
export const submitConsultationReview = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const callerId = request.auth.uid;

      const {orderId, rating, comment} = request.data || {};
      if (!orderId) throw new HttpsError("invalid-argument", "orderId is required");

      const inRange = (n: any) => typeof n === "number" && Number.isFinite(n) && n >= 1 && n <= 5;
      if (!inRange(rating)) throw new HttpsError("invalid-argument", "rating must be a number between 1 and 5");

      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found");
      const order = orderSnap.data()!;

      if (order.orderType !== "consultation") {
        throw new HttpsError("failed-precondition", "This order is not a consultation");
      }
      if (order.userId !== callerId) {
        throw new HttpsError("permission-denied", "Unauthorized: only the order's client can review it");
      }
      if (order.rating != null) {
        throw new HttpsError("already-exists", "This consultation has already been reviewed");
      }

      // Unlock on either signal: the expert marked a physical session
      // completed (updateConsultationSessionStatus), or the booked session
      // end time has passed — whichever comes first. Online consultations
      // never get orderStatus "completed", so this is a pure time gate for
      // them, unchanged from before.
      const completed = order.orderStatus === "completed";
      if (!completed) {
        const endsAtMs = order.sessionEndsAt?.toMillis?.();
        if (typeof endsAtMs !== "number") {
          throw new HttpsError("failed-precondition", "This consultation has no session end time; cannot review yet");
        }
        if (Date.now() < endsAtMs) {
          throw new HttpsError("failed-precondition", "You can rate this expert after the session has ended");
        }
      }

      const expertId = order.expertId;
      if (!expertId) throw new HttpsError("failed-precondition", "This order has no expert; cannot aggregate the rating");
      const expertiseType = order.expertiseType || "";

      const userDoc = await firestore.collection("users").doc(order.userId).get();
      const userName = userDoc.data()?.name || order.userName || "Anonymous";

      const reviewRef = firestore.collection("consultationReviews").doc(orderId);
      const expertRef = firestore.collection("field-experts").doc(expertId);
      const cleanComment = typeof comment === "string" ? comment.trim().slice(0, 1000) : "";

      await firestore.runTransaction(async (tx) => {
        const freshOrder = await tx.get(orderRef);
        if (!freshOrder.exists) throw new HttpsError("not-found", "Order not found");
        if (freshOrder.data()!.rating != null) {
          throw new HttpsError("already-exists", "This consultation has already been reviewed");
        }
        const expertSnap = await tx.get(expertRef);

        const sum = (expertSnap.data()?.ratingSum || 0) + rating;
        const cnt = (expertSnap.data()?.ratingCount || 0) + 1;

        tx.set(reviewRef, {
          orderId,
          userId: order.userId,
          expertId,
          expertiseType,
          rating,
          comment: cleanComment,
          userName,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        tx.update(orderRef, {
          rating,
          review: cleanComment,
          ratedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        tx.set(expertRef, {
          ratingSum: sum,
          ratingCount: cnt,
          rating: sum / cnt,
        }, {merge: true});
      });

      // Notify the expert of the new rating.
      const expertUserDoc = await firestore.collection("users").doc(expertId).get();
      const expertToken = expertUserDoc.data()?.fcmToken;
      if (expertToken) {
        await sendPushNotificationFieldExpert(
          firestore, expertId, expertToken,
          "⭐ New Review",
          `${userName} rated your consultation ${rating}/5.`,
          {orderId, type: "consultation_review_received", click_action: "OPEN_CONSULTATION_DETAILS"}
        );
      }

      logger.log(`✅ Consultation review submitted for order ${orderId} by ${callerId}`);
      return {success: true, reviewId: orderId};
    } catch (error: any) {
      logger.error("❌ submitConsultationReview error:", error);
      if (error instanceof HttpsError) {
        throw error;
      }
      throw new HttpsError("internal", error.message || "Failed to submit consultation review");
    }
  }
);

// =============================================================================
// Consultation chat — new-message fan-out (trigger).
//
// Triggered when: conversations/{conversationId}/messages/{messageId} is created.
// The conversation is a shared thread between the user and the matched field
// expert (conversationId == the consultation requestId). Clients write their own
// messages directly (guarded by security rules); this trigger is the privileged
// side that (1) maintains the parent conversation's last-message summary — which
// clients are NOT allowed to write — and (2) pushes an FCM notification to the
// recipient (the participant who did not send the message).
// =============================================================================
export const onConsultationMessageCreated = onDocumentCreated(
  {document: "conversations/{conversationId}/messages/{messageId}", region: "us-central1"},
  async (event) => {
    try {
      const snap = event.data;
      if (!snap) return;
      const message = snap.data();
      const conversationId = event.params.conversationId;

      const senderId: string = message.senderId;
      const text: string = typeof message.text === "string" ? message.text : "";
      if (!senderId) return;

      const convRef = firestore.collection("conversations").doc(conversationId);
      const convSnap = await convRef.get();
      if (!convSnap.exists) return;
      const conv = convSnap.data()!;

      // 1. Identify recipient with fallback to conv.userId / conv.expertId / conv.providerId
      const participants: string[] = Array.isArray(conv.participants) ? conv.participants : [];

      // Ensure participants array exists for future queries (fixes legacy conversations)
      if (!Array.isArray(conv.participants) && (conv.userId || conv.expertId || conv.providerId)) {
        const newParticipants = [conv.userId, conv.expertId || conv.providerId].filter(Boolean);
        if (newParticipants.length > 0 && newParticipants.length !== participants.length) {
          convRef.update({participants: newParticipants}).catch(() => {});
        }
      }

      let recipientId = participants.find((p) => p && p !== senderId && !["expert", "customer", "provider", "unknown_provider"].includes(p));
      if (!recipientId) {
        if (conv.userId && conv.userId !== senderId) {
          recipientId = conv.userId;
        } else if (conv.expertId && conv.expertId !== senderId) {
          recipientId = conv.expertId;
        } else if (conv.providerId && conv.providerId !== senderId) {
          recipientId = conv.providerId;
        }
      }

      const allParticipants = Array.from(new Set([
        ...participants,
        conv.userId,
        conv.expertId,
        conv.providerId,
        recipientId,
        senderId,
      ].filter((p): p is string => Boolean(p && typeof p === "string" && !["expert", "customer", "provider", "unknown_provider"].includes(p)))));

      // 2. Maintain the last-message summary, participants, and readBy status
      await convRef.update({
        lastMessage: text.slice(0, 120),
        lastMessageAt: admin.firestore.FieldValue.serverTimestamp(),
        lastSenderId: senderId,
        participants: allParticipants,
        readBy: [senderId],
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // 3. Notify the recipient
      if (!recipientId) return;

      const senderName = senderId === conv.expertId ?
        (conv.expertName || "Your expert") :
        (conv.userName || "Your client");

      await sendInAppNotificationAndPush(recipientId, {
        title: senderName,
        body: text.slice(0, 120) || "Sent you a message",
        category: "message",
        type: "consultation_message",
        link: `/messages?conversationId=${conversationId}`,
        data: {conversationId, type: "consultation_message", click_action: "OPEN_CONVERSATION"},
      }).catch((e) => logger.warn("Message notification error:", e));

      logger.log(`✅ onConsultationMessageCreated: ${conversationId} ${senderId}→${recipientId}`);
    } catch (error: any) {
      logger.error("❌ onConsultationMessageCreated error:", error);
    }
  }
);

// =============================================================================
// FUNCTION: Mint Stream Video token for a service booking audio call
// Separate from getStreamVideoToken (consultation-only). Works for accepted
// service bookings so the customer and provider can call each other.
// =============================================================================
export const getServiceCallToken = onCall(
  {region: "us-central1", secrets: ["STREAM_API_KEY", "STREAM_API_SECRET"]},
  async (request: any) => {
    try {
      if (!request.auth) {
        throw new HttpsError("unauthenticated", "User must be authenticated");
      }
      const userId = request.auth.uid;

      const targetId = (request.data?.orderId || request.data?.requestId || "").trim();
      if (!targetId) {
        throw new HttpsError("invalid-argument", "Missing orderId or requestId");
      }

      let participantFound = false;
      let streamName = "User";

      // 1. Try finding directly in `orders` collection
      const orderRef = firestore.collection("orders").doc(targetId);
      const orderSnap = await orderRef.get();

      if (orderSnap.exists) {
        const order = orderSnap.data()!;
        const isCustomer = userId === order.userId;
        const isProvider =
                    userId === order.providerId ||
                    userId === order.acceptedBy ||
                    userId === order.expertId;

        if (isCustomer || isProvider) {
          participantFound = true;
          streamName = isCustomer ?
            (order.userName || order.clientName || "Customer") :
            (order.providerName || order.acceptedByName || "Specialist");
        }
      }

      // 2. If not found in orders directly, try finding in `serviceRequests` collection
      if (!participantFound) {
        const reqRef = firestore.collection("serviceRequests").doc(targetId);
        const reqSnap = await reqRef.get();
        if (reqSnap.exists) {
          const req = reqSnap.data()!;
          const isCustomer = userId === req.userId || userId === req.clientId;
          const isProvider = userId === req.acceptedBy || userId === req.providerId;

          if (isCustomer || isProvider) {
            participantFound = true;
            streamName = isCustomer ?
              (req.userName || req.clientName || "Customer") :
              (req.acceptedByName || req.providerName || "Specialist");
          }
        }
      }

      // 3. If still not found, check if targetId matches bookingId or requestId on an orders doc
      if (!participantFound) {
        const byBookingId = await firestore
          .collection("orders")
          .where("bookingId", "==", targetId)
          .limit(1)
          .get();

        const orderDoc = !byBookingId.empty ?
          byBookingId.docs[0] :
          (
            await firestore
              .collection("orders")
              .where("requestId", "==", targetId)
              .limit(1)
              .get()
          ).docs[0];

        if (orderDoc?.exists) {
          const order = orderDoc.data();
          const isCustomer = userId === order.userId;
          const isProvider =
                        userId === order.providerId ||
                        userId === order.acceptedBy ||
                        userId === order.expertId;

          if (isCustomer || isProvider) {
            participantFound = true;
            streamName = isCustomer ?
              (order.userName || order.clientName || "Customer") :
              (order.providerName || order.acceptedByName || "Specialist");
          }
        }
      }

      if (!participantFound) {
        logger.warn(`⚠️ getServiceCallToken: user ${userId} not an authorized participant for target ${targetId}`);
        throw new HttpsError(
          "permission-denied",
          "You are not an authorized participant in this booking or order"
        );
      }

      const apiKey = (process.env.STREAM_API_KEY || "").trim();
      const apiSecret = (process.env.STREAM_API_SECRET || "").trim();
      if (!apiKey || !apiSecret) {
        throw new HttpsError("failed-precondition", "Stream Video calling is not configured");
      }

      const client = new StreamClient(apiKey, apiSecret);

      try {
        await client.upsertUsers([{id: userId, name: streamName, role: "user"}]);
      } catch (e: any) {
        logger.warn("⚠️ getServiceCallToken upsertUser failed (non-fatal):", e);
      }

      // 4-hour token — plenty for any service booking call
      // A call token works only in this call. A user token is valid in any call of the
      // type, so anyone holding one (e.g. from their own booking) could join others.
      const token = client.generateCallToken({
        user_id: userId,
        call_cids: [`default:consult-${targetId}`],
        validity_in_seconds: 4 * 3600,
      });

      const callId = `consult-${targetId}`;
      try {
        await client.video.call("default", callId).getOrCreate({
          data: {
            created_by_id: userId,
          },
        });
      } catch (callErr: any) {
        logger.warn("⚠️ getServiceCallToken call.getOrCreate failed (non-fatal):", callErr);
      }

      logger.log(`✅ getServiceCallToken: minted token for ${userId} on ${targetId}`);
      return {success: true, apiKey, token, userId, callId};
    } catch (error: any) {
      logger.error("❌ getServiceCallToken error:", error);
      if (error instanceof HttpsError) {
        throw error;
      }
      throw new HttpsError("internal", error?.message || "Could not start the service call");
    }
  }
);

/**
 * Mints a short-lived Stream Video user token for the signed-in client so they
 * can join the consultation call. The API secret never leaves the server; the
 * caller must own the consultation order (parity with the "no privileged writes
 * on the client" rule). Token validity tracks the booked session length so a
 * token can't outlive the paid window by much.
 */
export const getStreamVideoToken = onCall(

  {region: "us-central1", secrets: ["STREAM_API_KEY", "STREAM_API_SECRET"]},
  async (request: any) => {
    try {
      if (!request.auth) throw new Error("User must be authenticated");
      const userId = request.auth.uid;

      const {orderId} = request.data || {};
      if (!orderId) throw new Error("Missing orderId");

      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new Error("Order not found");
      const order = orderSnap.data()!;
      if (order.orderType !== "consultation") throw new Error("Not a consultation order");
      // Both sides of the call join with the same token endpoint: the client
      // (order.userId) and the expert (mirrored on the order as both expertId
      // and providerId). The old gate only accepted order.userId, so the expert
      // was rejected with a 500 and could never join. Accept every participant.
      const isParticipant =
                userId === order.userId ||
                userId === order.expertId ||
                userId === order.providerId;
      if (!isParticipant) throw new Error("You are not a participant in this consultation");
      const isClient = userId === order.userId;

      // Booked window + 30 min buffer, clamped to [1h, 24h] for token validity
      // below; also drives the booked-date gate right after.
      const hours = Number(order.hours) > 0 ? Number(order.hours) : 1;

      // Booked-date gating: never mint a token outside the booked call window.
      // A short grace period lets someone join a little early; the hard cutoff
      // is the booked end (sessionEndsAt if already computed, else start + hours)
      // so a stale booking can't be replayed into a call later either. Orders
      // whose date/time can't be parsed (legacy data) fail open rather than
      // blocking a legitimately booked call over a data gap.
      const startInstant = toWatInstant(order.preferredDate || "", order.preferredTime || "");
      if (startInstant) {
        const now = Date.now();
        const startMs = startInstant.getTime();
        const endMs = order.sessionEndsAt?.toMillis?.() ?? startMs + hours * 60 * 60 * 1000;
        if (now < startMs - CALL_JOIN_EARLY_GRACE_MIN * 60 * 1000) {
          throw new Error(
            `This consultation is booked for ${startInstant.toLocaleString("en-NG", {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: "Africa/Lagos",
            })}. You can join up to ${CALL_JOIN_EARLY_GRACE_MIN} minutes early.`
          );
        }
        if (now > endMs) {
          throw new Error("This consultation's booked time has passed.");
        }
      }

      // First-join anchor for the in-call countdown. Stream's own
      // `session.started_at` resets whenever everyone leaves a call, so anchoring
      // the countdown to it gives a rejoin a fresh full hour instead of the
      // remaining time. This transaction stamps `callStartedAt` on the order the
      // first time anyone mints a token for it and never touches it again —
      // every later mint (rejoin, the other party joining late, a reconnect)
      // reads back the SAME instant, so the booked window is a fixed deadline
      // from the true first join, immune to Stream's per-session resets.
      const sessionRef = firestore.collection("consultationSessions").doc(orderId);
      const nowTs = admin.firestore.Timestamp.now();
      const nowMs = Date.now();

      const callStartedAtMs = await firestore.runTransaction(async (tx) => {
        // Both reads first: Firestore refuses a transaction that reads after it writes, which
        // made the first token for every consultation fail (callStartedAt was never set).
        const freshSnap = await tx.get(orderRef);
        const freshSessionSnap = await tx.get(sessionRef);
        const freshOrder = freshSnap.data() || order;
        const existing = freshOrder.callStartedAt;
        let startedMs = existing?.toMillis?.();
        if (!startedMs) {
          tx.update(orderRef, {callStartedAt: nowTs});
          startedMs = nowTs.toMillis();
        }

        const sessionData = freshSessionSnap.data() || {};
        const startMs = startInstant?.getTime?.() || nowMs;
        const bookedEndMs = freshOrder.sessionEndsAt?.toMillis?.() ?? (startMs + hours * 60 * 60 * 1000);

        const sessionUpdates: any = {
          orderId,
          userId: freshOrder.userId,
          expertId: freshOrder.expertId || freshOrder.providerId,
          providerId: freshOrder.providerId || freshOrder.expertId,
          consultationName: freshOrder.consultationName || "Consultation",
          sessionType: "online",
          bookedStartAt: startInstant ? admin.firestore.Timestamp.fromDate(startInstant) : nowTs,
          bookedEndAt: admin.firestore.Timestamp.fromMillis(bookedEndMs),
          bookedHours: hours,
          updatedAt: nowTs,
        };

        if (!freshSessionSnap.exists) {
          sessionUpdates.createdAt = nowTs;
          sessionUpdates.sessionState = "waiting";
          sessionUpdates.totalOverlapSeconds = 0;
        }

        if (isClient) {
          if (!sessionData.clientJoinedAt) {
            sessionUpdates.clientJoinedAt = nowTs;
            const diffMin = Math.round((nowMs - startMs) / 60000);
            sessionUpdates.clientMinutesFromStart = diffMin;
          }
          sessionUpdates.lastClientActiveAt = nowTs;
        } else {
          if (!sessionData.providerJoinedAt) {
            sessionUpdates.providerJoinedAt = nowTs;
            const diffMin = Math.round((nowMs - startMs) / 60000);
            sessionUpdates.providerMinutesFromStart = diffMin;
            if (diffMin >= 15) {
              sessionUpdates.providerJoinedLate = true;
              sessionUpdates.providerLateMinutes = diffMin;
              sessionUpdates.latePenaltyPercent = 25;
            }
          }
          sessionUpdates.lastProviderActiveAt = nowTs;
        }

        const clientJoined = isClient ? (sessionData.clientJoinedAt || nowTs) : sessionData.clientJoinedAt;
        const providerJoined = !isClient ? (sessionData.providerJoinedAt || nowTs) : sessionData.providerJoinedAt;

        sessionUpdates.sessionState = "in_progress";
        if (clientJoined && providerJoined && !sessionData.bothConnectedAt) {
          sessionUpdates.bothConnectedAt = nowTs;
        }

        const isOrderStarting = freshOrder.orderStatus === "confirmed" || freshOrder.orderStatus === "upcoming";
        const orderUpdates: Record<string, any> = {
          callStartedAt: startedMs ? admin.firestore.Timestamp.fromMillis(startedMs) : nowTs,
          updatedAt: nowTs,
        };

        if (isOrderStarting) {
          orderUpdates.orderStatus = "service_started";
          orderUpdates.status = "service_started";
          orderUpdates["statusHistory.service_started"] = nowTs;
        }

        if (!isClient && sessionUpdates.providerJoinedLate && freshOrder.providerArrivedLate !== true) {
          orderUpdates.providerArrivedLate = true;
          orderUpdates.lateMinutes = sessionUpdates.providerLateMinutes;
          orderUpdates.extensionChoicePending = true;
          orderUpdates.extensionAccepted = null;
        }

        tx.update(orderRef, orderUpdates);

        if (!freshSessionSnap.exists) {
          tx.set(sessionRef, sessionUpdates);
        } else {
          tx.update(sessionRef, sessionUpdates);
        }

        return startedMs;
      });

      // .trim(): a secret set on Windows via `echo key | firebase ... secrets:set`
      // carries a trailing \r\n, which Stream rejects (WS closes 1006). Strip it
      // at read time so a dirty secret value still works.
      const apiKey = (process.env.STREAM_API_KEY || "").trim();
      const apiSecret = (process.env.STREAM_API_SECRET || "").trim();
      if (!apiKey || !apiSecret) throw new Error("Video calling is not configured");

      const client = new StreamClient(apiKey, apiSecret);

      // Keep the Stream-side display name fresh; never block token issuance on it.
      // Label the caller by who they actually are — the client's name for the
      // client, the expert's name for the expert — so the other side of the call
      // doesn't see the wrong name on the tile.
      const streamName = isClient ?
        order.userName || "User" :
        order.expertName || order.providerName || "Expert";
      // Both sides join with Stream's built-in "user" role. A custom "expert"
      // role is not defined in the Stream dashboard (or has permissions that deny
      // join/create-call), so minting the expert with role "expert" got their
      // join rejected on-device — the token returned fine but the call could
      // never be established. Keep everyone on the built-in role.
      try {
        await client.upsertUsers([
          {id: userId, name: streamName, role: "user"},
        ]);
      } catch (e: any) {
        logger.error("⚠️ getStreamVideoToken upsertUser failed (non-fatal):", e);
      }

      let token: string;
      try {
        const validity = Math.min(Math.max(hours * 3600 + 1800, 3600), 86400);
        // Scoped to this consultation's call only (callIdFor(requestId) in @easybuka/shared).
        token = client.generateCallToken({
          user_id: userId,
          call_cids: [`default:consult-${order.requestId || orderId}`],
          validity_in_seconds: validity,
        });
      } catch (e: any) {
        logger.error("❌ getStreamVideoToken: generateCallToken failed:", e);
        throw new Error("Could not generate video call credentials: " + (e?.message || "unknown error"));
      }

      logger.log(`✅ getStreamVideoToken: token minted for user ${userId} in order ${orderId}`);
      return {success: true, apiKey, token, userId, callStartedAt: callStartedAtMs};
    } catch (error: any) {
      logger.error("❌ getStreamVideoToken error:", error);
      throw new Error(error?.message || "Could not start the video call");
    }
  }
);

/**
 * Check if a user can send a message in a conversation.
 * Rejects if the linked booking/consultation has been resolved (messaging is disabled).
 * Called by the client before attempting to send a message; backend permission gate.
 */
export const checkMessagePermission = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const {requestId} = request.data;
      if (!requestId) throw new HttpsError("invalid-argument", "requestId is required");

      // Fetch the conversation to find the linked order
      const convoSnap = await firestore.doc(`conversations/${requestId}`).get();
      if (!convoSnap.exists) {
        throw new HttpsError("not-found", "Conversation not found");
      }

      const convoData = convoSnap.data()!;
      const orderId = convoData.orderId;

      // If no linked order, messaging is always allowed
      if (!orderId) {
        return {allowed: true};
      }

      // Fetch the booking to check its status
      const bookingSnap = await firestore.doc(`bookings/${orderId}`).get();
      if (!bookingSnap.exists) {
        // Booking missing: allow messaging (may be deleted or legacy)
        return {allowed: true};
      }

      const bookingData = bookingSnap.data()!;
      const bookingStatus = bookingData.status;

      // Check if the booking is resolved
      if (isServiceResolved(bookingStatus)) {
        throw new HttpsError(
          "failed-precondition",
          "This conversation has ended. The service is resolved and messaging is no longer available."
        );
      }

      return {allowed: true};
    } catch (error: any) {
      logger.error("❌ checkMessagePermission error:", error);
      if (error instanceof HttpsError) {
        throw error;
      }
      throw new HttpsError("internal", error.message || "Failed to check message permission");
    }
  }
);

/**
 * Rings the other participant when one side joins a consultation call, so they get
 * notified to come join too. Hand-rolled over FCM (reusing the same push pipeline as
 * `onConsultationMessageCreated`) rather than Stream's built-in ringing calls, since
 * no push provider (FCM/APNs) is registered in the Stream dashboard yet — without
 * that, Stream can't wake a backgrounded/closed app, only notify an open WS
 * connection, which this covers anyway via the foreground toast.
 *
 * Throttled per order+caller so rejoins/reconnects (or React effect double-invokes)
 * don't re-ring the peer every few seconds.
 */
export const notifyConsultationCallPeer = onCall(
  {region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) throw new Error("User must be authenticated");
      const callerId = request.auth.uid;

      const {orderId, mode} = request.data || {};
      if (!orderId) throw new Error("Missing orderId");

      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new Error("Order not found");
      const order = orderSnap.data()!;
      if (order.orderType !== "consultation") throw new Error("Not a consultation order");

      const expertUid: string | undefined = order.expertId || order.providerId;
      const isCallerClient = callerId === order.userId;
      const isCallerExpert = callerId === expertUid;
      if (!isCallerClient && !isCallerExpert) {
        throw new Error("You are not a participant in this consultation");
      }

      const recipientId: string | undefined = isCallerClient ? expertUid : order.userId;
      if (!recipientId) return {success: true, sent: false};

      const lastRingAtMs: number = order.callRingAt?.toMillis?.() ?? 0;
      if (order.callRingingBy === callerId && Date.now() - lastRingAtMs < 20_000) {
        return {success: true, sent: false};
      }
      await orderRef.update({
        callRingAt: admin.firestore.FieldValue.serverTimestamp(),
        callRingingBy: callerId,
      });

      const recipientDoc = await firestore.collection("users").doc(recipientId).get();
      const fcmToken = recipientDoc.data()?.fcmToken;
      if (!fcmToken) return {success: true, sent: false};

      const callerName = isCallerClient ?
        order.userName || "Your client" :
        order.expertName || order.providerName || "Your expert";
      const callMode = mode === "audio" ? "audio" : "video";
      const kind = callMode === "audio" ? "voice" : "video";

      await sendPushNotificationFieldExpert(
        firestore,
        recipientId,
        fcmToken,
        `${callerName} is calling`,
        `Tap to join the ${kind} call for your consultation.`,
        {orderId, type: "consultation_call", click_action: "OPEN_CONSULTATION_CALL", mode: callMode}
      );

      return {success: true, sent: true};
    } catch (error: any) {
      logger.error("❌ notifyConsultationCallPeer error:", error);
      throw new Error(error?.message || "Could not notify the other participant");
    }
  }
);

/**
 * Real-time event synchronization for consultation video/audio calls.
 * Reports peer connections, periodic in-call heartbeats (computing cumulative overlap seconds),
 * and participant leaves.
 */
export const syncConsultationCallEvent = onCall(
  {region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const callerId = request.auth.uid;
      const {orderId, event, elapsedSeconds} = request.data || {};
      if (!orderId || !event) throw new HttpsError("invalid-argument", "Missing orderId or event");

      const orderRef = firestore.collection("orders").doc(orderId);
      const sessionRef = firestore.collection("consultationSessions").doc(orderId);
      const nowTs = admin.firestore.Timestamp.now();

      await firestore.runTransaction(async (tx) => {
        const orderSnap = await tx.get(orderRef);
        if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found");
        const order = orderSnap.data()!;
        const isParticipant = callerId === order.userId || callerId === order.expertId || callerId === order.providerId;
        if (!isParticipant) throw new HttpsError("permission-denied", "Not a participant in this consultation");
        // The call room is for online sessions. An in-person session starts with the doorstep
        // code (updateConsultationSessionStatus); "completed" from here skipped it entirely.
        if (order.sessionType !== "online") {
          throw new HttpsError("failed-precondition", "This is an in-person consultation; it has no call room");
        }

        const isClient = callerId === order.userId;
        const sessionSnap = await tx.get(sessionRef);
        const session = sessionSnap.data() || {};

        // Events that move the order only count inside the booked window, the same one
        // getStreamVideoToken lets people in for. Before, any participant could mark a
        // session started or completed days early, and a completed order is paid out.
        if (event === "joined" || event === "connected" || event === "completed") {
          const startInstant = toWatInstant(order.preferredDate || "", order.preferredTime || "");
          if (startInstant) {
            const hours = Number(order.hours) > 0 ? Number(order.hours) : 1;
            const startMs = startInstant.getTime();
            const endMs = order.sessionEndsAt?.toMillis?.() ?? startMs + hours * 3600 * 1000;
            if (nowTs.toMillis() < startMs - CALL_JOIN_EARLY_GRACE_MIN * 60 * 1000) {
              throw new HttpsError("failed-precondition", "This consultation hasn't started yet");
            }
            if (event !== "completed" && nowTs.toMillis() > endMs) {
              throw new HttpsError("failed-precondition", "This consultation's booked time has passed");
            }
          }
        }
        // Only a session both sides attended can be completed; anything else is a no-show,
        // which the no-show claim and the settlement sweep decide from the join times.
        if (event === "completed" && !(session.clientJoinedAt && session.providerJoinedAt)) {
          throw new HttpsError("failed-precondition", "Both of you need to have joined before the session can be completed");
        }
        const sessionUpdates: any = {updatedAt: nowTs};

        if (event === "joined") {
          sessionUpdates.sessionState = "in_progress";
          if (isClient) {
            if (!session.clientJoinedAt) sessionUpdates.clientJoinedAt = nowTs;
            sessionUpdates.lastClientActiveAt = nowTs;
          } else {
            if (!session.providerJoinedAt) sessionUpdates.providerJoinedAt = nowTs;
            sessionUpdates.lastProviderActiveAt = nowTs;
          }
          if (order.orderStatus === "confirmed" || order.orderStatus === "upcoming") {
            tx.update(orderRef, {
              orderStatus: "service_started",
              status: "service_started",
              "statusHistory.service_started": nowTs,
              updatedAt: nowTs,
            });
          }
        } else if (event === "connected") {
          sessionUpdates.sessionState = "in_progress";
          if (!session.bothConnectedAt) sessionUpdates.bothConnectedAt = nowTs;
          if (order.orderStatus === "confirmed" || order.orderStatus === "upcoming") {
            tx.update(orderRef, {
              orderStatus: "service_started",
              status: "service_started",
              "statusHistory.service_started": nowTs,
              updatedAt: nowTs,
            });
          }
        } else if (event === "heartbeat") {
          if (isClient) sessionUpdates.lastClientActiveAt = nowTs;
          else sessionUpdates.lastProviderActiveAt = nowTs;
          if (typeof elapsedSeconds === "number" && elapsedSeconds > 0) {
            sessionUpdates.totalOverlapSeconds = admin.firestore.FieldValue.increment(elapsedSeconds);
          }
        } else if (event === "leave") {
          if (isClient) sessionUpdates.clientLeftAt = nowTs;
          else sessionUpdates.providerLeftAt = nowTs;
        } else if (event === "completed") {
          sessionUpdates.sessionState = "completed";
          sessionUpdates.completedAt = nowTs;
          if (order.orderStatus === "service_started" || order.orderStatus === "confirmed" || order.orderStatus === "upcoming") {
            tx.update(orderRef, {
              orderStatus: "completed",
              status: "completed",
              "statusHistory.completed": nowTs,
              updatedAt: nowTs,
            });
          }
        }

        if (sessionSnap.exists) {
          tx.update(sessionRef, sessionUpdates);
        } else {
          tx.set(sessionRef, {
            orderId,
            userId: order.userId,
            expertId: order.expertId || order.providerId,
            providerId: order.providerId || order.expertId,
            ...sessionUpdates,
            createdAt: nowTs,
          });
        }
      });

      if (event === "completed") {
        try {
          const freshOrderSnap = await orderRef.get();
          const freshOrder = freshOrderSnap.data();
          const freshSessionSnap = await firestore.collection("consultationSessions").doc(orderId).get();
          const freshSession = freshSessionSnap.data();
          if (freshOrder && freshSession && !freshOrder.escrowSettled && !freshOrder.escrowRefunded) {
            if (freshSession.providerJoinedLate && freshSession.extensionAccepted === false) {
              const totalAmount = Number(freshOrder.totalAmount) || 0;
              const pricing = freshOrder.pricing || {};
              const lateMin = Math.max(Number(freshSession.providerLateMinutes) || 15, 15);
              const clientRefund = consultationLateRefund(freshOrder); // 25% of the session, not transport (BUG-056)
              const commRate = typeof pricing.platformCommissionRate === "number" && pricing.platformCommissionRate > 0
                ? pricing.platformCommissionRate
                : CONSULTATION_LATE_EXPERT_FEE_RATE;
              // The expert is paid for the 75% of the fee left after the refund, at the late rate, plus
              // transport. Never VAT: the platform keeps the rest and records the VAT on it in full.
              const providerPayout = consultationExpertPayout(freshOrder, 0.75, 1 - commRate);
              const platformFee = Math.max(0, totalAmount - clientRefund - providerPayout);

              await processConsultationAutoResolution(orderRef, freshOrder, {
                orderStatus: "completed",
                subStatus: "provider_late_25_refund",
                clientRefund,
                providerPayout,
                platformFee,
                reason: "provider_late_25_refund",
                note: `Provider joined ${lateMin}m late (extension declined). 25% (₦${clientRefund.toLocaleString("en-NG")}) refunded to client; remaining net balance (₦${providerPayout.toLocaleString("en-NG")}) released to provider.`,
              });
            }
          }
        } catch (resErr) {
          logger.error("⚠️ syncConsultationCallEvent post-completion settlement error:", resErr);
        }
      }

      return {success: true};
    } catch (error: any) {
      logger.error("❌ syncConsultationCallEvent error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error?.message || "Failed to sync consultation call event");
    }
  }
);

/**
 * Client response to a provider's late join.
 * Implements the hybrid policy: client can choose to accept the extension (delivering full time),
 * or decline (stick to original end time with pro-rata refund for missed minutes).
 */
export const respondToProviderLateExtension = onCall(
  {region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const callerId = request.auth.uid;
      const {orderId, acceptExtension} = request.data || {};
      if (!orderId || typeof acceptExtension !== "boolean") {
        throw new HttpsError("invalid-argument", "orderId and acceptExtension (boolean) are required");
      }

      const orderRef = firestore.collection("orders").doc(orderId);
      const sessionRef = firestore.collection("consultationSessions").doc(orderId);
      const nowTs = admin.firestore.Timestamp.now();
      let newSessionEndsAtMs: number | null = null;

      await firestore.runTransaction(async (tx) => {
        const orderSnap = await tx.get(orderRef);
        if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found");
        const order = orderSnap.data()!;
        const isClient =
          callerId === order.userId ||
          callerId === order.clientId ||
          callerId === order.customerId ||
          (await verifyAdminAuth(request));
        if (!isClient) {
          throw new HttpsError("permission-denied", "Only the client can respond to session extensions");
        }

        const sessionSnap = await tx.get(sessionRef);
        const session = sessionSnap.data() || {};
        // One answer, only to an expert who really joined late, before the money moves (BUG-042).
        // Before, accept-then-decline gave the client the extra time and the 25% refund, and every
        // repeated accept pushed the end, and the expert's payout, back again.
        if (session.providerJoinedLate !== true) {
          throw new HttpsError("failed-precondition", "Your expert wasn't late, so there's nothing to answer.");
        }
        if (session.extensionAccepted === true || session.extensionAccepted === false) {
          throw new HttpsError("failed-precondition", "You've already answered about the late start.");
        }
        if (order.escrowSettled || order.escrowRefunded) {
          throw new HttpsError("failed-precondition", "This consultation has already been settled.");
        }
        const lateMinutes = Math.max(Number(session.providerLateMinutes) || 15, 15);

        if (acceptExtension) {
          const currentEndMs = order.sessionEndsAt?.toMillis?.() || (Date.now() + 3600000);
          const computedEndMs = currentEndMs + lateMinutes * 60 * 1000;
          newSessionEndsAtMs = computedEndMs;
          const newEndTs = admin.firestore.Timestamp.fromMillis(computedEndMs);

          tx.update(orderRef, {
            sessionEndsAt: newEndTs,
            extensionGrantedMinutes: lateMinutes,
            updatedAt: nowTs,
          });
          tx.update(sessionRef, {
            extensionAccepted: true,
            extensionMinutes: lateMinutes,
            bookedEndAt: newEndTs,
            updatedAt: nowTs,
          });
        } else {
          tx.update(sessionRef, {
            extensionAccepted: false,
            latePenaltyPercent: 25,
            updatedAt: nowTs,
          });
        }
      });

      return {success: true, extensionAccepted: acceptExtension, newSessionEndsAtMs};
    } catch (error: any) {
      logger.error("❌ respondToProviderLateExtension error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error?.message || "Failed to respond to extension");
    }
  }
);

/**
 * Resolves a consultation booking when one party does not show up.
 * Requires that 10 minutes have elapsed past the scheduled start time.
 * - Client claims provider no-show -> 100% refund to client, provider strike.
 * - Provider claims client no-show -> platform takes fee percentage, provider receives full net earnings.
 */
export const resolveConsultationNoShow = onCall(
  {region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const callerId = request.auth.uid;
      const {orderId} = request.data || {};
      if (!orderId) throw new HttpsError("invalid-argument", "Missing orderId");

      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found");
      const order = orderSnap.data()!;

      if (order.orderType !== "consultation") {
        throw new HttpsError("failed-precondition", "Order is not a consultation");
      }
      if (order.escrowSettled || order.escrowRefunded || order.orderStatus === "refunded") {
        throw new HttpsError("failed-precondition", "This consultation has already been settled or refunded");
      }

      const isClient =
        callerId === order.userId ||
        callerId === order.clientId ||
        callerId === order.customerId;
      const isProvider =
        callerId === order.expertId ||
        callerId === order.providerId ||
        callerId === order.specialistId;
      const isAdminCaller = await verifyAdminAuth(request);
      if (!isClient && !isProvider && !isAdminCaller) {
        throw new HttpsError("permission-denied", "Unauthorized: only consultation participants or an admin can resolve a no-show");
      }

      // Online sessions only. An in-person session never uses the call room, so "the expert
      // never joined" would always look true here, even after the visit took place.
      if (order.sessionType !== "online" && !isAdminCaller) {
        throw new HttpsError("failed-precondition", "This is an in-person consultation. Report a no-show from the on-site screen instead.");
      }

      const sessionSnap = await firestore.collection("consultationSessions").doc(orderId).get();
      const session = sessionSnap.data() || {};

      // The caller must have waited 10 minutes, counted from the later of the scheduled start
      // and their own (server-recorded) join. Joining early earns no credit, so nobody can
      // claim before the session has even begun. Nothing the client sends counts as waiting.
      const NO_SHOW_WAIT_MS = 10 * 60 * 1000;
      const toMs = (ts: any): number | null => ts?.toMillis ? ts.toMillis() : (ts?.seconds ? ts.seconds * 1000 : null);
      const startInstant = toWatInstant(order.preferredDate || order.date || "", order.preferredTime || order.time || "");
      const startMs = startInstant ? startInstant.getTime() : null;
      const joinedMs = toMs(isClient ? session.clientJoinedAt : session.providerJoinedAt);
      const waitFromMs = startMs !== null ? Math.max(startMs, joinedMs ?? startMs) : joinedMs;
      const waitSatisfied = isAdminCaller || (waitFromMs !== null && Date.now() - waitFromMs >= NO_SHOW_WAIT_MS);

      if (!waitSatisfied) {
        throw new HttpsError("failed-precondition", "You must wait at least 10 minutes past the scheduled start time or 10 minutes in the call room before claiming a no-show.");
      }
      const totalAmount = Number(order.totalAmount) || 0;
      const pricing = order.pricing || {};
      let fullProviderPayout = Number(pricing.providerTotalPayout);
      if (isNaN(fullProviderPayout) || fullProviderPayout <= 0) {
        fullProviderPayout = consultationExpertPayout(order);
      }
      const fullPlatformFee = Math.max(0, totalAmount - fullProviderPayout);

      if (isClient) {
        // Client claiming Provider No-Show
        if (session.providerJoinedAt) {
          throw new HttpsError("failed-precondition", "The expert has already joined this session.");
        }

        await processConsultationAutoResolution(orderRef, order, {
          orderStatus: "refunded",
          subStatus: "provider_no_show",
          clientRefund: totalAmount,
          providerPayout: 0,
          platformFee: 0,
          reason: "provider_no_show",
          note: "Expert did not show up within 10 minutes. 100% refund credited to client.",
          strikeProvider: true,
        });

        logger.log(`✅ Provider no-show resolved for order ${orderId}: ₦${totalAmount} refunded to client.`);
        return {success: true, resolution: "provider_no_show", refundedAmount: totalAmount};
      } else {
        // Provider claiming Client No-Show
        if (!session.providerJoinedAt) {
          throw new HttpsError("failed-precondition", "You must join the consultation call room before you can claim a client no-show.");
        }
        if (session.clientJoinedAt) {
          throw new HttpsError("failed-precondition", "The client has already joined this session.");
        }

        await processConsultationAutoResolution(orderRef, order, {
          orderStatus: "completed",
          subStatus: "client_no_show",
          clientRefund: 0,
          providerPayout: fullProviderPayout,
          platformFee: fullPlatformFee,
          reason: "client_no_show_compensation",
          note: "Client did not show up within 10 minutes. Full net earnings released to provider.",
        });

        logger.log(`✅ Client no-show resolved for order ${orderId}: ₦${fullProviderPayout} released to provider.`);
        return {success: true, resolution: "client_no_show", payoutAmount: fullProviderPayout};
      }
    } catch (error: any) {
      logger.error("❌ resolveConsultationNoShow error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error?.message || "Failed to resolve no-show");
    }
  }
);

/**
 * Resolves physical consultation no-show:
 * - Client claims provider no-show (15 min after scheduled start, expert never arrived/started):
 *   100% refund credited to client, ₦0 to provider, provider reliability strike recorded.
 * - Provider claims client no-show (15 min after scheduled start / arrival, provider on-site <1km):
 *   Provider receives full net payout + transport allowance; client forfeits escrow (₦0 refund).
 */
export const resolvePhysicalConsultationNoShow = onCall(
  {region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const callerId = request.auth.uid;
      const {orderId, providerLocation} = request.data || {};
      if (!orderId) throw new HttpsError("invalid-argument", "Missing orderId");

      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found");
      const order = orderSnap.data()!;

      if (order.orderType !== "consultation" || (order.sessionType !== "physical" && order.mode !== "physical")) {
        throw new HttpsError("failed-precondition", "Order is not a physical consultation");
      }
      if (order.escrowSettled || order.escrowRefunded || order.orderStatus === "refunded") {
        throw new HttpsError("failed-precondition", "This consultation has already been settled or refunded");
      }

      const isClient =
        callerId === order.userId ||
        callerId === order.clientId ||
        callerId === order.customerId;
      const isProvider =
        callerId === order.expertId ||
        callerId === order.providerId ||
        callerId === order.specialistId;
      const isAdminCaller = await verifyAdminAuth(request);
      if (!isClient && !isProvider && !isAdminCaller) {
        throw new HttpsError("permission-denied", "Unauthorized: only consultation participants or an admin can resolve a no-show");
      }

      // Check 15-minute wait requirement past scheduled start time
      const startInstant = toWatInstant(order.preferredDate || order.date || "", order.preferredTime || order.time || "");
      if (startInstant && !isAdminCaller) {
        const earliestClaimMs = startInstant.getTime() + 15 * 60 * 1000;
        if (Date.now() < earliestClaimMs) {
          throw new HttpsError("failed-precondition", "You must wait at least 15 minutes past the scheduled start time before claiming a no-show.");
        }
      }

      const totalAmount = Number(order.totalAmount) || 0;
      const pricing = order.pricing || {};

      if (isClient) {
        // Client claiming Provider No-Show
        if (order.orderStatus === "service_started" || order.orderStatus === "completed" || order.startOtpVerified) {
          throw new HttpsError("failed-precondition", "The expert has already arrived and started this consultation.");
        }

        await processConsultationAutoResolution(orderRef, order, {
          orderStatus: "refunded",
          subStatus: "provider_no_show",
          clientRefund: totalAmount,
          providerPayout: 0,
          platformFee: 0,
          reason: "provider_no_show",
          note: "Expert did not arrive or start the consultation within 15 minutes of scheduled time. 100% refund credited to client wallet.",
          strikeProvider: true,
        });

        logger.log(`✅ Physical provider no-show resolved for order ${orderId}: ₦${totalAmount} refunded to client.`);
        return {success: true, resolution: "provider_no_show", refundedAmount: totalAmount};
      } else {
        // Provider claiming Client No-Show at meetup location
        if (order.orderStatus === "service_started" || order.orderStatus === "completed") {
          throw new HttpsError("failed-precondition", "This consultation is already marked started or completed.");
        }

        // Verify provider GPS location against client destination
        const userLoc = order.userLocation;
        const uLat = userLoc?.lat ?? userLoc?.latitude;
        const uLng = userLoc?.lng ?? userLoc?.longitude;

        const pLoc = providerLocation || order.providerLocation;
        const pLat = pLoc?.lat ?? pLoc?.latitude;
        const pLng = pLoc?.lng ?? pLoc?.longitude;

        if (typeof uLat === "number" && typeof uLng === "number") {
          if (typeof pLat !== "number" || typeof pLng !== "number") {
            throw new HttpsError("invalid-argument", "Current GPS location is required to verify you are at the meetup destination.");
          }
          const distKm = calculateDistance(pLat, pLng, uLat, uLng);
          if (distKm > 1.0) {
            throw new HttpsError(
              "failed-precondition",
              `GPS verification failed: You are ${distKm.toFixed(1)} km away from the client's destination. You must be within 1.0 km to report a client no-show.`
            );
          }
        }

        let fullProviderPayout = Number(pricing.providerTotalPayout);
        if (isNaN(fullProviderPayout) || fullProviderPayout <= 0) {
          fullProviderPayout = consultationExpertPayout(order);
        }
        const fullPlatformFee = Math.max(0, totalAmount - fullProviderPayout);

        await processConsultationAutoResolution(orderRef, order, {
          orderStatus: "completed",
          subStatus: "client_no_show",
          clientRefund: 0,
          providerPayout: fullProviderPayout,
          platformFee: fullPlatformFee,
          reason: "client_no_show_compensation",
          note: "Client was not available at meetup location after expert waited 15+ minutes. Full net earnings released to provider.",
        });

        logger.log(`✅ Physical client no-show resolved for order ${orderId}: ₦${fullProviderPayout} released to provider.`);
        return {success: true, resolution: "client_no_show", payoutAmount: fullProviderPayout};
      }
    } catch (error: any) {
      logger.error("❌ resolvePhysicalConsultationNoShow error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error?.message || "Failed to resolve physical consultation no-show");
    }
  }
);

/**
 * Client response to physical consultation late arrival:
 * - Accept extension (+X minutes): Expert delivers full duration, provider receives 100% payout upon completion.
 * - Decline extension (25% refund): Keep original end time; 25% of total amount refunded to client, net remainder to provider.
 */
export const respondToPhysicalLateExtension = onCall(
  {region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const callerId = request.auth.uid;
      const {orderId, acceptExtension} = request.data || {};
      if (!orderId || typeof acceptExtension !== "boolean") {
        throw new HttpsError("invalid-argument", "orderId and acceptExtension (boolean) are required");
      }

      const orderRef = firestore.collection("orders").doc(orderId);
      const sessionRef = firestore.collection("consultationSessions").doc(orderId);
      const nowTs = admin.firestore.Timestamp.now();
      let newSessionEndsAtMs: number | null = null;

      await firestore.runTransaction(async (tx) => {
        const orderSnap = await tx.get(orderRef);
        if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found");
        // Read the order here: this used to use the `order` declared after the transaction, so every
        // call threw "Cannot access 'order' before initialization" (BUG-053).
        const order = orderSnap.data()!;
        const isClient =
          callerId === order.userId ||
          callerId === order.clientId ||
          callerId === order.customerId ||
          (await verifyAdminAuth(request));
        if (!isClient) {
          throw new HttpsError("permission-denied", "Only the client can respond to session extensions");
        }
        // One answer, only to an expert who really started late, before the money moves (as BUG-042).
        if (order.providerArrivedLate !== true) {
          throw new HttpsError("failed-precondition", "Your expert wasn't late, so there's nothing to answer.");
        }
        if (order.extensionAccepted === true || order.extensionAccepted === false) {
          throw new HttpsError("failed-precondition", "You've already answered about the late start.");
        }
        if (order.escrowSettled || order.escrowRefunded) {
          throw new HttpsError("failed-precondition", "This consultation has already been settled.");
        }

        const lateMinutes = Math.max(Number(order.lateMinutes) || 15, 15);

        if (acceptExtension) {
          const currentEndMs = order.sessionEndsAt?.toMillis?.() || (Date.now() + 3600000);
          const computedEndMs = currentEndMs + lateMinutes * 60 * 1000;
          newSessionEndsAtMs = computedEndMs;
          const newEndTs = admin.firestore.Timestamp.fromMillis(computedEndMs);

          tx.update(orderRef, {
            sessionEndsAt: newEndTs,
            extensionGrantedMinutes: lateMinutes,
            extensionAccepted: true,
            extensionChoicePending: false,
            updatedAt: nowTs,
          });
          tx.set(sessionRef, {
            extensionAccepted: true,
            extensionMinutes: lateMinutes,
            extensionChoicePending: false,
            bookedEndAt: newEndTs,
            updatedAt: nowTs,
          }, {merge: true});
        } else {
          tx.update(orderRef, {
            extensionAccepted: false,
            extensionChoicePending: false,
            latePenaltyPercent: 25,
            updatedAt: nowTs,
          });
          tx.set(sessionRef, {
            extensionAccepted: false,
            extensionChoicePending: false,
            latePenaltyPercent: 25,
            updatedAt: nowTs,
          }, {merge: true});
        }
      });

      // Send push notification to the expert
      const freshSnap = await orderRef.get();
      const order = freshSnap.data()!;
      const expertId = order.expertId || order.providerId;
      if (expertId) {
        const expertDoc = await firestore.collection("users").doc(expertId).get();
        const expertToken = expertDoc.data()?.fcmToken;
        if (expertToken) {
          const notifTitle = acceptExtension ? "⏱️ Session Extension Accepted" : "📋 Session End Time Kept";
          const notifBody = acceptExtension
            ? `Client accepted a ${order.lateMinutes || 15}-minute extension. Please deliver the full extended session.`
            : "Client opted to keep scheduled end time. A 25% refund will be granted upon completion.";
          await sendPushNotificationFieldExpert(
            firestore, expertId, expertToken,
            notifTitle, notifBody,
            {orderId, type: "consultation_extension_response", click_action: "OPEN_CONSULTATION_DETAILS"}
          ).catch(() => {});
        }
      }

      return {success: true, extensionAccepted: acceptExtension, newSessionEndsAtMs};
    } catch (error: any) {
      logger.error("❌ respondToPhysicalLateExtension error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error?.message || "Failed to respond to extension");
    }
  }
);

/**
 * Client cancels physical consultation while provider is already en route:
 * - Provider's travel transport allowance is guaranteed and paid to provider's wallet.
 * - Remaining balance is refunded to client's wallet.
 */
export const cancelPhysicalConsultationEnRoute = onCall(
  {region: "us-central1"},
  async (request: any) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const callerId = request.auth.uid;
      const {orderId, reason} = request.data || {};
      if (!orderId) throw new HttpsError("invalid-argument", "orderId is required");

      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found");
      const order = orderSnap.data()!;
      const isClient =
        callerId === order.userId ||
        callerId === order.clientId ||
        callerId === order.customerId ||
        (await verifyAdminAuth(request));
      if (!isClient) {
        throw new HttpsError("permission-denied", "Only the client can cancel this consultation");
      }
      if (order.orderStatus !== "provider_en_route") {
        throw new HttpsError("failed-precondition", "This cancellation flow only applies while the expert is en route.");
      }
      if (order.escrowSettled || order.escrowRefunded || order.orderStatus === "refunded") {
        throw new HttpsError("failed-precondition", "Order is already settled or refunded.");
      }

      const totalAmount = Number(order.totalAmount) || 0;
      const pricing = order.pricing || {};
      // The transport the client paid, from the order itself (consultation orders keep it as
      // transportFee, not under pricing): the old code missed it and paid 20% of the total, capped
      // at ₦2,000, so the expert was underpaid for the trip and the client over-refunded (BUG-054).
      const transportCompensation = Number(pricing.transportFee) || Number(pricing.providerTransportEarnings) || consultationCharges(order).transport;
      const providerPayout = Math.min(transportCompensation, totalAmount);
      const clientRefund = Math.max(0, totalAmount - providerPayout);

      await processConsultationAutoResolution(orderRef, order, {
        orderStatus: "refunded",
        subStatus: "cancelled_en_route_transport_paid",
        clientRefund,
        providerPayout,
        platformFee: 0,
        reason: "cancelled_en_route_transport_paid",
        note: `Cancelled by client while expert was en route. ₦${providerPayout.toLocaleString("en-NG")} transport allowance released to expert; remaining ₦${clientRefund.toLocaleString("en-NG")} refunded to client. Reason: ${reason || "Client cancelled trip"}.`,
      });

      logger.log(`✅ Consultation ${orderId} cancelled en-route: ₦${providerPayout} to provider, ₦${clientRefund} to client.`);
      return {success: true, clientRefund, providerPayout};
    } catch (error: any) {
      logger.error("❌ cancelPhysicalConsultationEnRoute error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error?.message || "Failed to cancel consultation en route");
    }
  }
);

/**
 * Cancel a paid consultation before it starts, by the client or the expert. With
 * `preview: true` it only returns the terms (consultationCancellationTerms) so the app can
 * show the refund before the person confirms. Otherwise it settles the escrow through
 * processConsultationAutoResolution (wallet refund, expert share held 48h, VAT on what the
 * platform keeps), marks the request cancelled, frees the expert's slot and tells the other side.
 */
export const cancelPaidConsultation = onCall(
  // Starts card refunds right away (startConsultationCardRefund calls Paystack).
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"]},
  async (request: any) => {
    try {
      if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
      const callerId = request.auth.uid;
      const {orderId, preview, reason, refundTo} = request.data || {};
      if (!orderId) throw new HttpsError("invalid-argument", "orderId is required");

      const orderRef = firestore.collection("orders").doc(String(orderId));
      const orderSnap = await orderRef.get();
      if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found");
      const order = orderSnap.data()!;
      if (order.orderType !== "consultation") throw new HttpsError("failed-precondition", "This order is not a consultation");

      const expertId = String(order.expertId || order.providerId || "");
      const by: "client" | "expert" | null = callerId === order.userId ? "client" : callerId === expertId ? "expert" : null;
      if (!by) throw new HttpsError("permission-denied", "Only the client or the expert can cancel this consultation");

      const startInstant = toWatInstant(order.preferredDate || order.date || "", order.preferredTime || order.time || "");
      const terms = consultationCancellationTerms(order, by, Date.now(), startInstant ? startInstant.getTime() : null);
      const cardRefundAvailable = canRefundToCard(order) && terms.clientRefund > 0;
      if (preview) return {...terms, cardRefundAvailable};
      if (!terms.allowed || !terms.tier) throw new HttpsError("failed-precondition", terms.message);
      if (refundTo === "card" && !cardRefundAvailable) {
        throw new HttpsError("failed-precondition", "This booking was paid from your wallet, so the refund goes back to your wallet.");
      }
      // The client chooses; when the expert cancels, a card payment goes back to the card.
      const destination: "wallet" | "card" = cardRefundAvailable && (by === "expert" || refundTo === "card") ? "card" : "wallet";

      const totalAmount = Number(order.totalAmount) || 0;
      const why = String(reason || "").slice(0, 300);
      await processConsultationAutoResolution(orderRef, order, {
        orderStatus: "refunded",
        subStatus: `cancelled_${terms.tier}`,
        clientRefund: terms.clientRefund,
        providerPayout: terms.expertPayout,
        platformFee: Math.max(0, totalAmount - terms.clientRefund - terms.expertPayout),
        reason: `cancelled_${terms.tier}`,
        note: `${by === "expert" ? "Cancelled by the expert" : "Cancelled by the client"} (${terms.tier.replace("_", " ")}). ` +
          `₦${terms.clientRefund.toLocaleString("en-NG")} refunded to the client` +
          (terms.expertPayout > 0 ? `, ₦${terms.expertPayout.toLocaleString("en-NG")} to the expert` : "") +
          (why ? `. Reason: ${why}` : "."),
        strikeProvider: by === "expert",
        refundTo: destination,
      });

      // processConsultationAutoResolution returns quietly if the order was settled meanwhile.
      const after = (await orderRef.get()).data() || {};
      if (after.subStatus !== `cancelled_${terms.tier}`) {
        throw new HttpsError("failed-precondition", "This consultation was settled a moment ago, so nothing was cancelled.");
      }
      await orderRef.update({cancelledBy: by, cancelledAt: admin.firestore.FieldValue.serverTimestamp(), cancelReason: why || null});
      if (destination === "card") {
        // Start now; if Paystack is slow or refuses, processConsultationCardRefundsJob retries.
        await startConsultationCardRefund(firestore, orderRef.id).catch((e) => logger.warn("Card refund will be retried by the sweep:", e));
      }

      // Free the expert's slot: the double-booking check skips entries marked cancelled.
      if (expertId) await freeExpertSlot(expertId, orderRef.id);
      if (order.requestId) {
        await firestore.collection("consultationRequests").doc(String(order.requestId)).update({
          status: "cancelled",
          cancelledBy: by,
          cancelledReason: why || (by === "expert" ? "Cancelled by the expert" : "Cancelled by the client"),
          cancelledAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }).catch((e) => logger.warn("Marking the request cancelled failed:", e));
      }

      const otherId = by === "client" ? expertId : String(order.userId || "");
      const title = order.consultationName || "consultation";
      if (otherId) {
        await sendInAppNotificationAndPush(otherId, by === "client" ? {
          title: "Consultation cancelled",
          body: `The client cancelled the ${title} on ${order.preferredDate} at ${order.preferredTime}.` +
            (terms.expertPayout > 0 ? ` ₦${terms.expertPayout.toLocaleString("en-NG")} is on its way to your wallet.` : ""),
          category: "order",
          type: "consultation_cancelled",
          link: `/field-experts/consultation-details/${orderRef.id}`,
          data: {type: "consultation_cancelled", orderId: orderRef.id},
        } : {
          title: "Your expert cancelled",
          body: `Your ${title} on ${order.preferredDate} at ${order.preferredTime} was cancelled by the expert. ` +
            (destination === "card" ?
              `₦${terms.clientRefund.toLocaleString("en-NG")} is being refunded to your card (usually 5-10 working days).` :
              `₦${terms.clientRefund.toLocaleString("en-NG")} has been refunded to your wallet.`),
          category: "order",
          type: "consultation_cancelled",
          link: `/order/consultation/${orderRef.id}`,
          data: {type: "consultation_cancelled", orderId: orderRef.id},
        }).catch((e) => logger.warn("Cancellation notification error:", e));
      }

      logger.log(`✅ Consultation ${orderRef.id} cancelled by ${by} (${terms.tier}): ₦${terms.clientRefund} to client, ₦${terms.expertPayout} to expert.`);
      return {success: true, ...terms, refundTo: destination};
    } catch (error: any) {
      logger.error("❌ cancelPaidConsultation error:", error);
      if (error instanceof HttpsError) throw error;
      throw new HttpsError("internal", error?.message || "Failed to cancel the consultation");
    }
  }
);


// ==========================================================================
// PROVIDER-SIDE FUNCTIONS (merged from the provider repo during monorepo
// consolidation, 2026-09-14). These were previously deployed from the
// provider app's own functions/ codebase; they now live here so a single
// `firebase deploy` manages the whole backend. See getStreamVideoToken above
// for the shared consultation-call token (the provider's duplicate copy was
// dropped in favour of this app's fixed version).
// ==========================================================================

// Gmail transporter for transactional email (shared/email.ts)
// Google Cloud Vision client, lazily initialised (OCR for document verification).
let visionClient: ImageAnnotatorClient | null = null;
/**
 * Get the lazily-initialised, memoized Google Cloud Vision client used for
 * OCR (document verification, expiry-date extraction). The library itself is
 * loaded here, on first use, not at the top of the file: it was about half of
 * the code every function loads on a cold start, and only the two OCR
 * functions use it (PERF-04).
 * @return {Promise<ImageAnnotatorClient>} The shared Vision client instance.
 */
async function getVisionClient(): Promise<ImageAnnotatorClient> {
  if (!visionClient) {
    const {ImageAnnotatorClient: Client} = await import("@google-cloud/vision");
    visionClient = new Client();
  }
  return visionClient;
}

// =============================================================================
// EMAIL TEMPLATE SYSTEM
// Beautiful, world-class EazyBuka-branded HTML emails for all auth flows.
// Shared design: dark header, amber accent bar, white content card, clean footer.
// =============================================================================

// Upgraded sendWelcomeEmail — differentiates Client vs Provider with tailored copy
export const sendWelcomeEmail = onDocumentCreated(
  {
    document: "users/{userId}",
    region: "us-central1",
    secrets: ["EMAIL_PASSWORD"],
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const userData = snapshot.data();
    const email = userData.email;
    const firstName = userData.firstName || "there";
    const role = userData.role || "client";
    const appUrl = PRODUCTION_ORIGINS[0] || DEFAULT_APP_URL;

    if (!email) {
      logger.log("sendWelcomeEmail: no email on user doc, skipping");
      return;
    }

    const isProvider = role === "provider";

    const clientBody = `
          <p class="greeting">Hi ${firstName}! 👋</p>
          <p class="body-text">
            Welcome to <strong style="color:#0f172a;">EazyBuka</strong> — Nigeria's most trusted platform for booking verified, skilled service professionals.
            Your account is live and ready to go.
          </p>
          <p class="body-text">Here's everything waiting for you:</p>
          <div class="feature-list">
            <div class="feature-item">
              <div class="feature-icon">🔍</div>
              <div class="feature-text">
                <span class="feature-label">Discover Experts Near You</span>
                Browse hundreds of verified professionals — plumbers, electricians, tutors, cleaners, and more — right in your area.
              </div>
            </div>
            <div class="feature-item">
              <div class="feature-icon">📅</div>
              <div class="feature-text">
                <span class="feature-label">Book in Minutes</span>
                Pick your service, choose a time that works for you, and confirm in seconds. It's that easy.
              </div>
            </div>
            <div class="feature-item">
              <div class="feature-icon">🔒</div>
              <div class="feature-text">
                <span class="feature-label">Pay Safely via Escrow</span>
                Your payment is held securely and only released to the provider once the job is done to your satisfaction.
              </div>
            </div>
            <div class="feature-item">
              <div class="feature-icon">💬</div>
              <div class="feature-text">
                <span class="feature-label">Chat & Video Consultations</span>
                Reach out to experts directly through our integrated messaging and one-click video call system.
              </div>
            </div>
          </div>
          <div class="cta-block">
            <a href="${appUrl}/dashboard" class="cta-btn">Explore Services &rarr;</a>
          </div>
          <div class="security-note">
            &#128737; <strong>Your account is secured.</strong> We use end-to-end encryption and bank-grade escrow to keep your money and personal data safe at all times.
          </div>
        `;

    const providerBody = `
          <p class="greeting">Hi ${firstName}! 👋</p>
          <p class="body-text">
            Welcome to <strong style="color:#0f172a;">EazyBuka for Professionals</strong> — the platform built to help independent service experts build a
            sustainable, verified business with guaranteed payouts and zero payment chasing.
          </p>
          <p class="body-text">Follow these steps to start receiving bookings:</p>
          <div class="feature-list">
            <div class="feature-item">
              <div class="feature-icon" style="font-weight:800;font-size:13px;">01</div>
              <div class="feature-text">
                <span class="feature-label">Complete Your Profile</span>
                Upload a photo, write your professional bio, and highlight your expertise — clients trust a complete profile.
              </div>
            </div>
            <div class="feature-item">
              <div class="feature-icon" style="font-weight:800;font-size:13px;">02</div>
              <div class="feature-text">
                <span class="feature-label">List Your Services</span>
                Add the services you offer with clear pricing and time estimates so clients know exactly what to expect.
              </div>
            </div>
            <div class="feature-item">
              <div class="feature-icon" style="font-weight:800;font-size:13px;">03</div>
              <div class="feature-text">
                <span class="feature-label">Get Verified</span>
                Submit your credentials for EazyBuka verification. A verified badge earns you priority placement and significantly higher booking rates.
              </div>
            </div>
            <div class="feature-item">
              <div class="feature-icon" style="font-weight:800;font-size:13px;">04</div>
              <div class="feature-text">
                <span class="feature-label">Go Live &amp; Earn</span>
                Accept bookings, complete jobs, and receive automatic wallet payouts — no invoices, no chasing.
              </div>
            </div>
          </div>
          <div class="cta-block">
            <a href="${appUrl}/dashboard" class="cta-btn">Set Up Your Profile &rarr;</a>
          </div>
          <div class="security-note">
            &#128176; <strong>Zero setup fee &mdash; guaranteed payouts.</strong> Escrow funds unlock automatically upon job confirmation, transferred directly into your EazyBuka wallet.
          </div>
        `;

    const html = buildBaseEmail({
      preheader: isProvider ?
        `Welcome to EazyBuka, ${firstName}! Set up your profile and start accepting bookings today.` :
        `Welcome to EazyBuka, ${firstName}! Browse expert professionals and book your first service.`,
      headerTitle: isProvider ? `Welcome Aboard, ${firstName}!` : `Welcome to EazyBuka, ${firstName}!`,
      headerEmoji: isProvider ? "🚀" : "🎉",
      bodyHtml: isProvider ? providerBody : clientBody,
    });

    try {
      await sendMailWithRetry({
        from: "EazyBuka <eazybuka@gmail.com>",
        to: email,
        subject: isProvider ?
          "Welcome to EazyBuka! Your provider account is ready 🚀" :
          "Welcome to EazyBuka! Let's get you started 🎉",
        html,
      });
      logger.log(`✅ Welcome email (${role}) sent to ${email}`);
    } catch (error: any) {
      logger.error("❌ Error sending welcome email:", error.message);
    }
  }
);

/**
 * Email the account owner that a phone number was verified on their account.
 * The number must come from the Firebase Auth record (never from the client),
 * so it is trusted E.164 and safe to place in the HTML.
 * @param {string} userId The account's uid.
 * @param {string} phoneNumber The verified number, from the Auth record.
 * @param {string} [fingerprintId] Optional device fingerprint for rate limiting.
 * @return {Promise<boolean>} True if the mail was sent.
 */
async function sendPhoneVerifiedEmailFor(userId: string, phoneNumber: string, fingerprintId?: string): Promise<boolean> {
  const appUrl = PRODUCTION_ORIGINS[0] || DEFAULT_APP_URL;
  const userDoc = await firestore.collection("users").doc(userId).get();
  if (!userDoc.exists) {
    throw new HttpsError("not-found", "User profile not found.");
  }
  const userData = userDoc.data()!;
  const email = userData.email;
  const firstName = escapeHtml(userData.firstName || "there");

  if (!email) {
    logger.log("sendPhoneVerifiedEmail: no email on record, skipping");
    return false;
  }

  await checkEmailRateLimit("phoneVerified", userId, 5, fingerprintId);

  const verifiedAt = new Date().toLocaleString("en-NG", {
    timeZone: "Africa/Lagos",
    dateStyle: "long",
    timeStyle: "short",
  });

  const bodyHtml = `
        <p class="greeting">Hi ${firstName},</p>
        <p class="body-text">
          Your phone number has been <strong style="color:#166534;">successfully verified</strong> on EazyBuka.
          Your account is now fully active and secured.
        </p>
        <div class="info-card">
          <div class="info-row">
            <div style="font-size:20px;">📱</div>
            <div>
              <span style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;display:block;">Verified Number</span>
              <span style="font-size:15px;font-weight:700;color:#0f172a;">${phoneNumber}</span>
            </div>
          </div>
          <div class="info-row">
            <div style="font-size:20px;">🕐</div>
            <div>
              <span style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;display:block;">Verified At</span>
              <span style="font-size:15px;font-weight:700;color:#0f172a;">${verifiedAt} (WAT)</span>
            </div>
          </div>
        </div>
        <div class="cta-block">
          <a href="${appUrl}/dashboard" class="cta-btn">Go to Dashboard &rarr;</a>
        </div>
        <div class="warning-note">
          &#128274; <strong>Didn't verify this number?</strong> If you did not initiate this action, please
          <a href="${appUrl}/help" style="color:#92400e;font-weight:700;">contact our support team</a> immediately to secure your account.
        </div>
        <p class="body-text" style="margin-top:20px;font-size:13px;color:#94a3b8;">
          EazyBuka will <strong>never</strong> ask for your OTP, password, or payment details over email or phone.
        </p>
      `;

  const html = buildBaseEmail({
    preheader: `Your EazyBuka phone number ${phoneNumber} has been verified successfully.`,
    headerTitle: "Phone Number Verified",
    headerEmoji: "✅",
    bodyHtml,
  });

  try {
    await sendMailWithRetry({
      from: "EazyBuka Security <eazybuka@gmail.com>",
      to: email,
      subject: "Your phone number has been verified ✅ — EazyBuka",
      html,
    });
    logger.log(`✅ Phone verified email sent to ${email}`);
    return true;
  } catch (error: any) {
    logger.error("❌ Error sending phone verified email:", error.message);
    return false;
  }
}

// Phone verified confirmation email. Kept for builds that still call it after
// SMS sign-up; new code calls markPhoneVerified, which sends the same mail.
// The number is read from the Auth record, not the request, so a caller
// can't put arbitrary text into the email.
interface SendPhoneVerifiedEmailData {
    phoneNumber?: string;
    fingerprintId?: string;
}
export const sendPhoneVerifiedEmail = onCall<SendPhoneVerifiedEmailData>(
  {region: "us-central1", secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Must be authenticated.");
    }
    const authUser = await admin.auth().getUser(request.auth.uid);
    if (!authUser.phoneNumber) {
      throw new HttpsError("failed-precondition", "No verified phone number on this account.");
    }
    const sent = await sendPhoneVerifiedEmailFor(request.auth.uid, authUser.phoneNumber, request.data?.fingerprintId);
    return {success: sent};
  }
);

// Provider account verified email — triggered when admin sets verified=true on a provider's user doc
export const sendProviderVerifiedEmail = onDocumentUpdated(
  {
    document: "users/{userId}",
    region: "us-central1",
    secrets: ["EMAIL_PASSWORD"],
  },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after) return;

    // Only fire when verified flips false → true for a provider
    if (before.verified === after.verified) return;
    if (after.verified !== true) return;
    if (after.role !== "provider") return;

    const email = after.email;
    const firstName = after.firstName || "there";
    const appUrl = PRODUCTION_ORIGINS[0] || DEFAULT_APP_URL;

    if (!email) {
      logger.log("sendProviderVerifiedEmail: no email, skipping");
      return;
    }

    const bodyHtml = `
          <p class="greeting">Congratulations, ${firstName}! &#127881;</p>
          <p class="body-text">
            We've reviewed your credentials and are thrilled to confirm that your
            <strong style="color:#0f172a;">EazyBuka Provider account is now fully verified</strong>.
            Your profile now displays the trusted EazyBuka Verified badge.
          </p>
          <div class="feature-list">
            <div class="feature-item">
              <div class="feature-icon">&#9989;</div>
              <div class="feature-text">
                <span class="feature-label">Verified Badge Active</span>
                Your profile now carries the EazyBuka Verified mark — instantly boosting client confidence and your booking conversion rate.
              </div>
            </div>
            <div class="feature-item">
              <div class="feature-icon">&#128640;</div>
              <div class="feature-text">
                <span class="feature-label">Priority Placement</span>
                Verified providers appear at the top of search results and are prioritised for high-value, nearby service requests.
              </div>
            </div>
            <div class="feature-item">
              <div class="feature-icon">&#128179;</div>
              <div class="feature-text">
                <span class="feature-label">Full Payout Access Unlocked</span>
                You now have access to same-day wallet settlements with no holding periods.
              </div>
            </div>
            <div class="feature-item">
              <div class="feature-icon">&#11088;</div>
              <div class="feature-text">
                <span class="feature-label">Collect Verified Reviews</span>
                Only verified providers can receive official EazyBuka client reviews — the most trusted social proof on the platform.
              </div>
            </div>
          </div>
          <div class="cta-block">
            <a href="${appUrl}/dashboard" class="cta-btn">Start Accepting Bookings &rarr;</a>
          </div>
          <div class="security-note">
            &#127774; <strong>Pro tip:</strong> Add portfolio photos and fill in every section of your profile to maximise your visibility and first-week booking rate.
          </div>
        `;

    const html = buildBaseEmail({
      preheader: `Great news ${firstName} — your EazyBuka provider account has been verified! Start accepting bookings now.`,
      headerTitle: "Your Account is Verified!",
      headerEmoji: "🏅",
      bodyHtml,
    });

    try {
      await sendMailWithRetry({
        from: "EazyBuka Team <eazybuka@gmail.com>",
        to: email,
        subject: `You're now a Verified EazyBuka Provider 🏅 — ${firstName}, start accepting bookings!`,
        html,
      });
      logger.log(`✅ Provider verified email sent to ${email}`);
    } catch (error: any) {
      logger.error("❌ Error sending provider verified email:", error.message);
    }
  }
);

// Custom password reset email — bypasses Firebase Console template restrictions.
// Uses admin.auth().generatePasswordResetLink() to get the real Firebase-signed
// reset URL, then delivers it inside our own branded HTML email via nodemailer.
// The client calls this instead of sendPasswordResetEmail() from the Auth SDK.
interface SendPasswordResetLinkData {
    email: string;
    fingerprintId?: string;
}
export const sendPasswordResetLink = onCall<SendPasswordResetLinkData>(
  {region: "us-central1", secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    const {email} = request.data;
    logger.log(`sendPasswordResetLink: invoked for ${email}`);

    if (!email || typeof email !== "string" || !email.includes("@")) {
      logger.log("sendPasswordResetLink: rejected — invalid-argument");
      throw new HttpsError("invalid-argument", "A valid email address is required.");
    }

    logger.log("sendPasswordResetLink: checking rate limit");
    await checkEmailRateLimit("passwordReset", email.trim().toLowerCase(), 5, request.data.fingerprintId);
    logger.log("sendPasswordResetLink: rate limit check passed");

    // generatePasswordResetLink throws auth/user-not-found if the email
    // isn't registered. We swallow that error and return success anyway to
    // prevent email enumeration attacks (same behaviour as the client SDK).
    let resetLink: string;
    try {
      resetLink = await admin.auth().generatePasswordResetLink(email.trim().toLowerCase());
      logger.log("sendPasswordResetLink: reset link generated");
    } catch (err: any) {
      if (err.code === "auth/user-not-found" || err.code === "auth/email-not-found") {
        logger.log(`sendPasswordResetLink: no account for ${email} — silent no-op`);
        return {success: true}; // Don't reveal the account doesn't exist
      }
      logger.error("sendPasswordResetLink: generatePasswordResetLink failed:", err.message);
      throw new HttpsError("internal", "Failed to generate reset link. Please try again.");
    }

    const bodyHtml = `
          <p class="greeting">Hi there,</p>
          <p class="body-text">
            We received a request to reset the password for the EazyBuka account associated with
            <strong style="color:#0f172a;">${email}</strong>.
          </p>
          <p class="body-text">
            Click the button below to set a new password. This link is valid for
            <strong style="color:#0f172a;">1 hour</strong> and can only be used once.
          </p>

          <div class="cta-block">
            <a href="${resetLink}" class="cta-btn">Reset My Password &rarr;</a>
          </div>

          <p style="font-size:12px;color:#94a3b8;text-align:center;margin:10px 0 28px;word-break:break-all;line-height:1.6;">
            Button not working? Copy this link into your browser:<br/>
            <a href="${resetLink}" style="color:#64748b;">${resetLink}</a>
          </p>

          <div class="info-card" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px 24px;margin:0 0 20px;">
            <p style="font-size:12px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;margin-bottom:14px;">What happens next</p>
            <div style="display:flex;align-items:flex-start;gap:14px;padding:10px 0;border-bottom:1px solid #f1f5f9;">
              <div style="width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,#FFDB58,#F59E0B);font-size:12px;font-weight:800;color:#0f172a;text-align:center;line-height:28px;flex-shrink:0;">1</div>
              <div style="font-size:14px;color:#334155;line-height:1.6;padding-top:4px;">Click the button above to open a secure EazyBuka page where you can enter your new password.</div>
            </div>
            <div style="display:flex;align-items:flex-start;gap:14px;padding:10px 0;border-bottom:1px solid #f1f5f9;">
              <div style="width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,#FFDB58,#F59E0B);font-size:12px;font-weight:800;color:#0f172a;text-align:center;line-height:28px;flex-shrink:0;">2</div>
              <div style="font-size:14px;color:#334155;line-height:1.6;padding-top:4px;">Choose a strong password — at least 6 characters with a mix of letters, numbers, and symbols.</div>
            </div>
            <div style="display:flex;align-items:flex-start;gap:14px;padding:10px 0;">
              <div style="width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,#FFDB58,#F59E0B);font-size:12px;font-weight:800;color:#0f172a;text-align:center;line-height:28px;flex-shrink:0;">3</div>
              <div style="font-size:14px;color:#334155;line-height:1.6;padding-top:4px;">Once saved, you'll be signed in automatically and redirected to your dashboard.</div>
            </div>
          </div>

          <div class="warning-note" style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:14px 18px;font-size:13px;color:#9a3412;line-height:1.6;">
            &#x26A0;&#xFE0F; <strong>Didn't request this?</strong> You can safely ignore this email. Your password won't change and this link expires automatically in 1 hour.
          </div>
          <div class="security-note" style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:14px 18px;margin-top:12px;font-size:13px;color:#166534;line-height:1.6;">
            &#128737; <strong>Security reminder:</strong> EazyBuka will <em>never</em> ask for your password, OTP, or payment details over email or phone. If you receive such a request, please report it immediately.
          </div>
        `;

    const html = buildBaseEmail({
      preheader: "Reset your EazyBuka password — your secure link is inside. Expires in 1 hour.",
      headerTitle: "Password Reset Request",
      headerEmoji: "🔐",
      bodyHtml,
    });

    try {
      await sendMailWithRetry({
        from: "EazyBuka Security <eazybuka@gmail.com>",
        to: email,
        subject: "Reset your EazyBuka password 🔐",
        html,
      });
      logger.log(`✅ Password reset email sent to ${email}`);
      return {success: true};
    } catch (err: any) {
      logger.error("❌ Error sending password reset email:", err.message);
      throw new HttpsError("internal", "Failed to send reset email. Please try again.");
    }
  }
);

// checkContactAvailability was removed (QA BUG-004): no app used it, and it told anyone
// whether an email or phone number had an account.

const PHONE_OTP_COOLDOWN_SCHEDULE_SEC = [30, 60, 120, 240, 600]; // stays at 600s once exhausted
// The escalating cooldown above is the real defense (by the 5th attempt you're
// already waiting 10min between tries, capping abuse velocity on its own) — this
// daily cap is just a backstop. Kept generous because SMS delivery in this app's
// market (Nigeria) is known to be unreliable, so legitimate retries (didn't
// arrive, resend; typo'd a field, restart signup) can add up fast — a low cap
// here would turn "SMS didn't arrive" into "locked out for a day."
const PHONE_OTP_DAILY_CAP = 20;
const PHONE_OTP_FINGERPRINT_DAILY_CAP = 15;

/**
 * Format seconds as "45m" / "3h" / "3h 20m" / "less than a minute" — used in
 * the daily-cap error message so users get an actual ETA instead of a vague
 * "try again tomorrow" (the window resets 24h from their first request, not
 * at midnight).
 * @param {number} totalSeconds The seconds remaining until retry is allowed.
 * @return {string} The formatted, human-readable retry-after string.
 */
function formatRetryAfter(totalSeconds: number): string {
  const s = Math.max(totalSeconds, 0);
  const hours = Math.floor(s / 3600);
  const minutes = Math.ceil((s % 3600) / 60);
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return `${minutes}m`;
  return "less than a minute";
}

/**
 * Enforce an exponential per-number cooldown (escalates with attemptCount
 * within a rolling 24h window) plus a daily cap, mirroring
 * checkEmailRateLimit's shape but with an escalating wait instead of a flat
 * one. Also keyed by device fingerprint so one browser cycling through
 * numbers is caught even though each number is under its own cap.
 * signInWithPhoneNumber talks directly to Firebase Identity Platform (not
 * through this backend), so this only protects requests that go through our
 * own UI — it's not a substitute for Firebase's own reCAPTCHA/quota.
 * @param {string} phoneNumber The phone number being rate-limited.
 * @param {string} [fingerprintId] Optional device fingerprint for a second, independent cap.
 * @return {Promise<void>} Resolves if under the limit; throws otherwise.
 */
async function enforcePhoneOtpRateLimit(phoneNumber: string, fingerprintId?: string): Promise<void> {
  const now = Date.now();

  const checkAndBump = async (docId: string, dailyCap: number) => {
    const ref = firestore.collection("phoneOtpRateLimits").doc(docId);
    await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.data();

      const windowStillOpen = !!data?.windowStart && now - data.windowStart < DAY_MS;
      const attemptCount = windowStillOpen ? (data?.attemptCount ?? 0) : 0;

      const requiredWaitMs =
                PHONE_OTP_COOLDOWN_SCHEDULE_SEC[Math.min(attemptCount, PHONE_OTP_COOLDOWN_SCHEDULE_SEC.length - 1)] * 1000;

      if (data?.lastSentAt && now - data.lastSentAt < requiredWaitMs) {
        const waitSeconds = Math.ceil((requiredWaitMs - (now - data.lastSentAt)) / 1000);
        throw new HttpsError(
          "resource-exhausted",
          `Please wait ${waitSeconds}s before requesting another code.`,
          {waitSeconds}
        );
      }

      if (attemptCount >= dailyCap) {
        const resetAt = data!.windowStart + DAY_MS;
        const retryAfterSeconds = Math.ceil((resetAt - now) / 1000);
        throw new HttpsError(
          "resource-exhausted",
          `Too many verification code requests today. Please try again in ${formatRetryAfter(retryAfterSeconds)}.`,
          {retryAfterSeconds, resetAt}
        );
      }

      tx.set(ref, {
        lastSentAt: now,
        windowStart: windowStillOpen ? data!.windowStart : now,
        attemptCount: attemptCount + 1,
      });
    });
  };

  await checkAndBump(`phone_${phoneNumber}`, PHONE_OTP_DAILY_CAP);
  if (fingerprintId) {
    await checkAndBump(`phone_fp_${fingerprintId}`, PHONE_OTP_FINGERPRINT_DAILY_CAP);
  }
}

interface CheckPhoneOtpRateLimitData {
    phoneNumber: string;
    fingerprintId?: string;
}

// Client-invoked gate: called right before signInWithPhoneNumber on both the
// initial send and every resend, in sign-up.tsx and sign-in.tsx. Unauthenticated
// (runs before the user has any session).
export const checkPhoneOtpRateLimit = onCall<CheckPhoneOtpRateLimitData>(
  {region: "us-central1"},
  async (request) => {
    const {phoneNumber, fingerprintId} = request.data;
    if (!phoneNumber || typeof phoneNumber !== "string") {
      throw new HttpsError("invalid-argument", "A valid phone number is required.");
    }
    await enforcePhoneOtpRateLimit(phoneNumber.trim(), fingerprintId);
    return {success: true};
  }
);

type SignupRole = "client" | "provider";

interface ProfileLocation {
    latitude: number;
    longitude: number;
    accuracy: number;
}

interface UserProfileInput {
    firstName: string;
    lastName: string;
    email: string;
    role: SignupRole;
    emailVerified: boolean;
    /** Only set when the Auth record already carries a verified number. */
    phoneNumber?: string | null;
    gender?: string | null;
    referralCode?: string | null;
    location?: ProfileLocation | null;
    locationEnabled?: boolean;
    notificationsEnabled?: boolean;
}

/**
 * Narrow an untrusted role string to the two roles sign-up may create.
 * @param {unknown} role The role sent by the client.
 * @return {SignupRole} The validated role.
 */
function parseSignupRole(role: unknown): SignupRole {
  if (role === "client" || role === "provider") return role;
  throw new HttpsError("invalid-argument", "Invalid account role.");
}

/**
 * Trim a person's name and check it is a sensible length.
 * @param {unknown} value The name sent by the client.
 * @param {string} label "First name" / "Last name", for the error message.
 * @return {string} The trimmed name.
 */
function parseName(value: unknown, label: string): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length < 1 || name.length > 60) {
    throw new HttpsError("invalid-argument", `${label} is required.`);
  }
  return name;
}

/**
 * Create every per-user document (profile, services, field-experts, events,
 * bookings, wallet, settings, and activeProviders for providers) in one batch.
 * Refuses to overwrite an existing profile.
 * @param {string} userId The new account's uid.
 * @param {UserProfileInput} input The validated profile fields.
 * @return {Promise<void>} Resolves once the batch commits.
 */
async function createUserProfileDocs(userId: string, input: UserProfileInput): Promise<void> {
  const {
    firstName,
    lastName,
    email,
    role,
    emailVerified,
    phoneNumber,
    gender,
    referralCode,
    location,
    locationEnabled = false,
    notificationsEnabled = false,
  } = input;

  let geoPoint: admin.firestore.GeoPoint | null = null;
  let hasValidLocation = false;
  if (location && typeof location.latitude === "number" && typeof location.longitude === "number") {
    if (isNaN(location.latitude) || isNaN(location.longitude) ||
        location.latitude < -90 || location.latitude > 90 ||
        location.longitude < -180 || location.longitude > 180) {
      throw new HttpsError("invalid-argument", "Valid location coordinates are required");
    }
    geoPoint = new admin.firestore.GeoPoint(location.latitude, location.longitude);
    hasValidLocation = true;
  }

  // Never overwrite an existing profile: it would reset verified,
  // profileComplete, the wallet doc, etc.
  const existingUserDoc = await firestore.collection("users").doc(userId).get();
  if (existingUserDoc.exists) {
    throw new HttpsError("already-exists", "An account already exists. Please sign in instead.");
  }

  const batch = firestore.batch();
  const userRef = firestore.collection("users").doc(userId);
  batch.set(userRef, {
    userId,
    firstName,
    lastName,
    email,
    role,
    phoneNumber: phoneNumber || null,
    emailVerified,
    phoneVerified: !!phoneNumber,
    gender: gender || null,
    referralCode: referralCode || null,

    // Location data (can be updated when permissions are granted)
    location: geoPoint,
    locationAccuracy: hasValidLocation && location ? location.accuracy : null,
    locationUpdatedAt: hasValidLocation ? admin.firestore.FieldValue.serverTimestamp() : null,

    verified: false,
    locationEnabled: !!locationEnabled,
    notificationsEnabled: !!notificationsEnabled,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    isActive: true,
    profileComplete: false,
  });

  const servicesRef = firestore.collection("services").doc(userId);
  batch.set(servicesRef, {
    userId,
    verified: false,
    verifying: false,
    verifiedServices: [],
    amountEarned: 0,
    upcomingBookingsCount: 0,
    completedBookingsCount: 0,
    incomingBookings: [],
    upcomingBookings: [],
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const fieldExpertRef = firestore.collection("field-experts").doc(userId);
  batch.set(fieldExpertRef, {
    userId,
    expertise: [],
    rating: 0,
    totalReviews: 0,
    verified: false,
    // Public profile only: bookings, earnings and contact details live on
    // field-experts/{uid}/private/profile (see shared/expert-private.ts).
    courses: [],
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const eventsRef = firestore.collection("events").doc(userId);
  batch.set(eventsRef, {
    userId,
    events: [],
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const bookingsRef = firestore.collection("bookings").doc(userId);
  batch.set(bookingsRef, {
    userId,
    bookings: [],
    totalBookings: 0,
    activeBookings: 0,
    completedBookings: 0,
    cancelledBookings: 0,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const walletRef = firestore.collection("wallets").doc(userId);
  batch.set(walletRef, {
    userId,
    balance: 0,
    currency: "NGN",
    transactions: [],
    totalEarnings: 0,
    totalSpending: 0,
    totalRefunded: 0,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  const settingsRef = firestore.collection("settings").doc(userId);
  batch.set(settingsRef, {
    userId,
    notifications: {
      email: true,
      push: !!notificationsEnabled,
      sms: false,
    },
    privacy: {
      profileVisibility: "public",
      showEmail: false,
      showPhoneNumber: false,
    },
    language: "en",
    theme: "light",
    locationServices: !!locationEnabled,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // If provider, create active provider entry for faster nearby queries
  if (role === "provider") {
    const activeProviderRef = firestore.collection("activeProviders").doc(userId);
    batch.set(activeProviderRef, {
      userId,
      location: geoPoint,
      isAvailable: true,
      isOnline: hasValidLocation && !!locationEnabled,
      locationUpdatedAt: hasValidLocation ? admin.firestore.FieldValue.serverTimestamp() : null,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  await batch.commit();
  logger.log(`User collections created for ${userId} (${role}, location: ${hasValidLocation && location ? `${location.latitude}, ${location.longitude}` : "pending"})`);
}

interface CreateUserCollectionsData {
    firstName: string;
    lastName: string;
    email?: string;
    gender?: string;
    referralCode?: string;
    location?: ProfileLocation | null;
    locationEnabled?: boolean;
    notificationsEnabled?: boolean;
    role: string;
}

// Creates the profile for an account that already exists in Firebase Auth but
// has no users/{uid} doc yet, i.e. a first Google sign-in. Email sign-ups go
// through completeEmailSignup instead, which creates the Auth account too. The
// email and phone are taken from the Auth token, never from the request.
export const createUserCollections = onCall<CreateUserCollectionsData>(
  {
    region: "us-central1",
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError(
        "unauthenticated",
        "User must be authenticated"
      );
    }

    const data = request.data || ({} as CreateUserCollectionsData);
    const token = request.auth.token;
    // Builds released before email sign-up link the email to an SMS account
    // right before calling this, and their token may not carry it yet, so fall
    // back to the request's email for them.
    const email = (token.email || (typeof data.email === "string" ? data.email.trim() : "")).toLowerCase();
    if (!email) {
      throw new HttpsError("invalid-argument", "This sign-in method didn't provide an email address.");
    }

    try {
      await createUserProfileDocs(request.auth.uid, {
        firstName: parseName(data.firstName, "First name"),
        lastName: typeof data.lastName === "string" ? data.lastName.trim().slice(0, 60) : "",
        email,
        role: parseSignupRole(data.role),
        emailVerified: token.email_verified === true,
        phoneNumber: token.phone_number || null,
        gender: data.gender || null,
        referralCode: data.referralCode || null,
        location: data.location || null,
        locationEnabled: data.locationEnabled,
        notificationsEnabled: data.notificationsEnabled,
      });
      return {
        success: true,
        message: "User collections created successfully",
        userId: request.auth.uid,
      };
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      logger.error("Error creating user collections:", error);
      throw new HttpsError("internal", "Failed to create user collections");
    }
  }
);

// ── Email-code sign-up ───────────────────────────────────────────────────────
// Sign-up proves the email with a 6-digit code instead of an SMS. The phone is
// verified later, in provider KYC (see markPhoneVerified).
//   1. startEmailSignup     emails a code and stores only its salted hash.
//   2. completeEmailSignup  checks the code, creates the Auth account
//                           (emailVerified: true) and the profile docs.
// The client then signs in with the email and password it just chose.

const SIGNUP_CODE_TTL_MS = 10 * 60 * 1000;
const SIGNUP_CODE_MAX_ATTEMPTS = 5;
const SIGNUP_CODE_COOLDOWN_MS = 30 * 1000;
const SIGNUP_CODE_RECIPIENT_DAILY_CAP = 8;
const SIGNUP_CODE_IP_DAILY_CAP = 100; // generous: many NG mobile users share a carrier IP
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Lower-case, trim and validate an email address from the client.
 * @param {unknown} value The email sent by the client.
 * @return {string} The normalised email.
 */
function parseEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    throw new HttpsError("invalid-argument", "Please enter a valid email address.");
  }
  return email;
}

/**
 * Doc id for an email's pending sign-up code. Hashed so the address itself
 * isn't a readable key.
 * @param {string} email The normalised email.
 * @return {string} The document id.
 */
function signupCodeDocId(email: string): string {
  return crypto.createHash("sha256").update(email).digest("hex");
}

/**
 * Hash a sign-up code with its salt.
 * @param {string} code The 6-digit code.
 * @param {string} salt The per-code random salt.
 * @return {string} The hex digest.
 */
function hashSignupCode(code: string, salt: string): string {
  return crypto.createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

type StoredCodeOutcome =
  | {status: "ok"; data: admin.firestore.DocumentData}
  | {status: "missing" | "expired" | "locked"}
  | {status: "wrong"; remaining: number};

/**
 * Check a typed code against a stored {hash, salt, attempts, expiresAt} doc in
 * a transaction, counting the attempt. Returns the outcome instead of throwing,
 * because throwing inside the transaction would roll back the attempts bump.
 * Deletes the doc once it is expired or out of attempts.
 * @param {admin.firestore.DocumentReference} ref The stored code document.
 * @param {string} code The code the user typed.
 * @param {number} maxAttempts Wrong tries allowed before the code is void.
 * @return {Promise<StoredCodeOutcome>} What happened.
 */
async function checkStoredCode(
  ref: admin.firestore.DocumentReference,
  code: string,
  maxAttempts: number
): Promise<StoredCodeOutcome> {
  return firestore.runTransaction(async (tx): Promise<StoredCodeOutcome> => {
    const snap = await tx.get(ref);
    const stored = snap.data();
    if (!stored) return {status: "missing"};
    if (Date.now() > stored.expiresAt) {
      tx.delete(ref);
      return {status: "expired"};
    }
    if (stored.attempts >= maxAttempts) {
      tx.delete(ref);
      return {status: "locked"};
    }
    const expected = Buffer.from(stored.hash, "hex");
    const actual = Buffer.from(hashSignupCode(code, stored.salt), "hex");
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      const attempts = stored.attempts + 1;
      if (attempts >= maxAttempts) tx.delete(ref);
      else tx.update(ref, {attempts});
      return {status: "wrong", remaining: maxAttempts - attempts};
    }
    return {status: "ok", data: stored};
  });
}

/**
 * Turn a failed checkStoredCode outcome into the HttpsError the client shows.
 * @param {StoredCodeOutcome} outcome A non-ok outcome.
 * @return {HttpsError} The error to throw.
 */
function storedCodeError(outcome: StoredCodeOutcome): HttpsError {
  if (outcome.status === "missing" || outcome.status === "expired") {
    return new HttpsError("deadline-exceeded", "This code has expired. Request a new one.");
  }
  if (outcome.status === "wrong" && outcome.remaining > 0) {
    return new HttpsError(
      "invalid-argument",
      `That code isn't right. ${outcome.remaining} ${outcome.remaining === 1 ? "try" : "tries"} left.`,
      {remaining: outcome.remaining}
    );
  }
  return new HttpsError("resource-exhausted", "Too many wrong attempts. Request a new code.");
}

interface StartEmailSignupData {
    email: string;
    firstName?: string;
    fingerprintId?: string;
}

export const startEmailSignup = onCall<StartEmailSignupData>(
  {region: "us-central1", secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    const email = parseEmail(request.data?.email);
    const firstName = typeof request.data?.firstName === "string" ?
      request.data.firstName.trim().slice(0, 60) : "";
    const fingerprintId = request.data?.fingerprintId;
    const ip = request.rawRequest?.ip || "unknown";

    let emailTaken = false;
    try {
      await admin.auth().getUserByEmail(email);
      emailTaken = true;
    } catch (error: any) {
      if (error.code !== "auth/user-not-found") {
        logger.error("❌ startEmailSignup email lookup error:", error);
        throw new HttpsError("internal", "Could not start sign-up. Please try again.");
      }
    }
    if (emailTaken) {
      throw new HttpsError("already-exists", "This email already has an account. Please sign in instead.");
    }

    await checkEmailRateLimit("signupCode", signupCodeDocId(email), SIGNUP_CODE_RECIPIENT_DAILY_CAP, fingerprintId, SIGNUP_CODE_COOLDOWN_MS);
    await checkEmailRateLimit("signupCodeIp", ip.replace(/[^a-zA-Z0-9]/g, "_"), SIGNUP_CODE_IP_DAILY_CAP, undefined, 0);

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    const salt = crypto.randomBytes(16).toString("hex");
    await firestore.collection("emailSignupCodes").doc(signupCodeDocId(email)).set({
      hash: hashSignupCode(code, salt),
      salt,
      attempts: 0,
      expiresAt: Date.now() + SIGNUP_CODE_TTL_MS,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const greeting = firstName ? `Hi ${escapeHtml(firstName)},` : "Hi there,";
    const bodyHtml = `
          <p class="greeting">${greeting}</p>
          <p class="body-text">Use this code to finish creating your EazyBuka account:</p>
          <div style="margin:24px 0;text-align:center;">
            <span style="display:inline-block;font-size:34px;font-weight:800;letter-spacing:10px;color:#0f172a;background:#fffbeb;border:1px solid #fde68a;border-radius:14px;padding:16px 24px;">${code}</span>
          </div>
          <p class="body-text">The code expires in 10 minutes.</p>
          <p class="body-text" style="margin-top:20px;font-size:13px;color:#94a3b8;">
            Didn't try to sign up? You can ignore this email. EazyBuka will <strong>never</strong> ask you for this code.
          </p>
        `;
    const html = buildBaseEmail({
      preheader: `${code} is your EazyBuka verification code`,
      headerTitle: "Confirm your email",
      headerEmoji: "✉️",
      bodyHtml,
    });

    try {
      await sendMailWithRetry({
        from: "EazyBuka <eazybuka@gmail.com>",
        to: email,
        subject: `${code} is your EazyBuka code`,
        text: `${code} is your EazyBuka verification code. It expires in 10 minutes.`,
        html,
      });
    } catch (error: any) {
      logger.error("❌ startEmailSignup send error:", error.message);
      throw new HttpsError("unavailable", "We couldn't send the code. Please try again.");
    }
    return {success: true, expiresInSec: SIGNUP_CODE_TTL_MS / 1000};
  }
);

interface CompleteEmailSignupData {
    email: string;
    code: string;
    password: string;
    firstName: string;
    lastName: string;
    referralCode?: string;
    role: string;
}

export const completeEmailSignup = onCall<CompleteEmailSignupData>(
  {region: "us-central1"},
  async (request) => {
    const data = request.data || ({} as CompleteEmailSignupData);
    const email = parseEmail(data.email);
    const role = parseSignupRole(data.role);
    const firstName = parseName(data.firstName, "First name");
    const lastName = parseName(data.lastName, "Last name");
    const code = typeof data.code === "string" ? data.code.trim() : "";
    const password = typeof data.password === "string" ? data.password : "";
    if (!/^\d{6}$/.test(code)) {
      throw new HttpsError("invalid-argument", "Enter the 6-digit code from your email.");
    }
    if (password.length < 8 || password.length > 128 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      throw new HttpsError("invalid-argument", "Password must be at least 8 characters with a letter and a number.");
    }

    const codeRef = firestore.collection("emailSignupCodes").doc(signupCodeDocId(email));
    const outcome = await checkStoredCode(codeRef, code, SIGNUP_CODE_MAX_ATTEMPTS);
    if (outcome.status !== "ok") throw storedCodeError(outcome);

    let uid: string;
    try {
      const created = await admin.auth().createUser({
        email,
        password,
        displayName: `${firstName} ${lastName}`,
        emailVerified: true,
      });
      uid = created.uid;
    } catch (error: any) {
      if (error.code === "auth/email-already-exists") {
        throw new HttpsError("already-exists", "This email already has an account. Please sign in instead.");
      }
      if (error.code === "auth/invalid-password") {
        throw new HttpsError("invalid-argument", "Please choose a stronger password.");
      }
      logger.error("❌ completeEmailSignup createUser error:", error);
      throw new HttpsError("internal", "Could not create your account. Please try again.");
    }

    try {
      await createUserProfileDocs(uid, {
        firstName,
        lastName,
        email,
        role,
        emailVerified: true,
        referralCode: typeof data.referralCode === "string" && data.referralCode.trim() ?
          data.referralCode.trim().toUpperCase().slice(0, 40) : null,
      });
    } catch (error) {
      // Roll back the Auth account so the email isn't left "taken" with no profile.
      logger.error("❌ completeEmailSignup profile error, rolling back auth user:", error);
      await admin.auth().deleteUser(uid).catch((e) => logger.error("❌ rollback deleteUser failed:", e));
      throw new HttpsError("internal", "Could not create your account. Please try again.");
    }

    await codeRef.delete().catch(() => undefined);
    return {success: true};
  }
);

// ── Phone verification (provider / field-expert KYC) ────────────────────────
// Same shape as the email code: we generate a 6-digit code, keep only its
// salted hash in phoneVerificationCodes/{uid}, and Termii delivers it by SMS
// (DND route), WhatsApp or a voice call. No Firebase phone auth or reCAPTCHA.
// The verified number lives on users/{uid} (phoneNumber + phoneVerified);
// firestore.rules stop clients writing phoneVerified or changing a verified
// number.

const PHONE_CODE_TTL_MS = 10 * 60 * 1000;
const PHONE_CODE_MAX_ATTEMPTS = 5;

/**
 * Normalise a phone number to E.164 (+<country><number>). Nigerian local
 * numbers (080..., 81..., 234...) are accepted and converted.
 * @param {unknown} value The number sent by the client.
 * @return {string} The E.164 number.
 */
function parseE164(value: unknown): string {
  let digits = typeof value === "string" ? value.replace(/[\s()-]/g, "") : "";
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (/^0\d{10}$/.test(digits)) digits = `234${digits.slice(1)}`;
  else if (/^[789]\d{9}$/.test(digits)) digits = `234${digits}`;
  if (!/^[1-9]\d{7,14}$/.test(digits)) {
    throw new HttpsError("invalid-argument", "Enter a valid phone number.");
  }
  return `+${digits}`;
}

interface SendPhoneVerificationCodeData {
    phoneNumber: string;
    channel?: string;
    fingerprintId?: string;
}

export const sendPhoneVerificationCode = onCall<SendPhoneVerificationCodeData>(
  {region: "us-central1", secrets: TERMII_SECRETS},
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Please sign in again.");
    }
    const userId = request.auth.uid;
    const phoneNumber = parseE164(request.data?.phoneNumber);
    const channel: PhoneCodeChannel = PHONE_CODE_CHANNELS.includes(request.data?.channel as PhoneCodeChannel) ?
      request.data.channel as PhoneCodeChannel : "sms";

    // One verified number per account: refuse a number another account owns.
    const owners = await firestore.collection("users")
      .where("phoneNumber", "==", phoneNumber)
      .where("phoneVerified", "==", true)
      .limit(2)
      .get();
    if (owners.docs.some((d) => d.id !== userId)) {
      throw new HttpsError("already-exists", "This number is already verified on another EazyBuka account.");
    }

    // Escalating cooldown + daily cap per number and per device (shared with
    // the old SMS flow), plus a per-account cap so one account can't cycle numbers.
    await enforcePhoneOtpRateLimit(phoneNumber, request.data?.fingerprintId);
    await checkEmailRateLimit("phoneCodeUid", userId, 15, undefined, 0);

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
    const salt = crypto.randomBytes(16).toString("hex");
    const codeRef = firestore.collection("phoneVerificationCodes").doc(userId);
    await codeRef.set({
      phoneNumber,
      channel,
      hash: hashSignupCode(code, salt),
      salt,
      attempts: 0,
      expiresAt: Date.now() + PHONE_CODE_TTL_MS,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    try {
      await sendPhoneCode(channel, phoneNumber, code);
    } catch (error: any) {
      logger.error(`❌ sendPhoneVerificationCode (${channel}) failed:`, error?.message || error);
      await codeRef.delete().catch(() => undefined);
      const label = channel === "whatsapp" ? "WhatsApp" : channel === "voice" ? "a call" : "SMS";
      throw new HttpsError("unavailable", `We couldn't send the code by ${label}. Please try again shortly.`);
    }
    logger.log(`📱 Phone code sent to ${userId} via ${channel}`);
    return {success: true, phoneNumber, channel, expiresInSec: PHONE_CODE_TTL_MS / 1000};
  }
);

export const confirmPhoneVerificationCode = onCall<{code: string; fingerprintId?: string}>(
  {region: "us-central1", secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Please sign in again.");
    }
    const userId = request.auth.uid;
    const code = typeof request.data?.code === "string" ? request.data.code.trim() : "";
    if (!/^\d{6}$/.test(code)) {
      throw new HttpsError("invalid-argument", "Enter the 6-digit code.");
    }

    const codeRef = firestore.collection("phoneVerificationCodes").doc(userId);
    const outcome = await checkStoredCode(codeRef, code, PHONE_CODE_MAX_ATTEMPTS);
    if (outcome.status !== "ok") throw storedCodeError(outcome);
    const phoneNumber: string = outcome.data.phoneNumber;

    // Re-check ownership: another account may have verified it meanwhile.
    const owners = await firestore.collection("users")
      .where("phoneNumber", "==", phoneNumber)
      .where("phoneVerified", "==", true)
      .limit(2)
      .get();
    if (owners.docs.some((d) => d.id !== userId)) {
      await codeRef.delete().catch(() => undefined);
      throw new HttpsError("already-exists", "This number is already verified on another EazyBuka account.");
    }

    const userRef = firestore.collection("users").doc(userId);
    const snap = await userRef.get();
    if (!snap.exists) {
      throw new HttpsError("not-found", "User profile not found.");
    }
    await userRef.update({
      phoneNumber,
      phoneVerified: true,
      phoneVerifiedAt: admin.firestore.FieldValue.serverTimestamp(),
      phoneVerificationChannel: outcome.data.channel || "sms",
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await codeRef.delete().catch(() => undefined);

    try {
      await sendPhoneVerifiedEmailFor(userId, phoneNumber, request.data?.fingerprintId);
    } catch (error: any) {
      logger.error("⚠️ confirmPhoneVerificationCode email skipped:", error.message);
    }
    return {success: true, phoneNumber};
  }
);

interface UpdateUserLocationAndPermissionsData {
    location?: {
        latitude: number;
        longitude: number;
        accuracy: number;
    } | null;
    locationEnabled?: boolean;
    notificationsEnabled?: boolean;
    cameraEnabled?: boolean;
}

export const updateUserLocationAndPermissions = onCall<UpdateUserLocationAndPermissionsData>(
  { region: "us-central1" },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "User must be authenticated");
    }
    const userId = request.auth.uid;
    const { location, locationEnabled, notificationsEnabled, cameraEnabled } = request.data;

    const updates: Record<string, any> = {
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    if (locationEnabled !== undefined) updates.locationEnabled = locationEnabled;
    if (notificationsEnabled !== undefined) updates.notificationsEnabled = notificationsEnabled;
    if (cameraEnabled !== undefined) updates.cameraEnabled = cameraEnabled;

    let geoPoint: admin.firestore.GeoPoint | null = null;
    let hasValidLocation = false;
    if (location && typeof location.latitude === "number" && typeof location.longitude === "number") {
      if (
        !isNaN(location.latitude) &&
        !isNaN(location.longitude) &&
        location.latitude >= -90 &&
        location.latitude <= 90 &&
        location.longitude >= -180 &&
        location.longitude <= 180
      ) {
        geoPoint = new admin.firestore.GeoPoint(location.latitude, location.longitude);
        updates.location = geoPoint;
        updates.locationAccuracy = location.accuracy;
        updates.locationUpdatedAt = admin.firestore.FieldValue.serverTimestamp();
        hasValidLocation = true;
      }
    }

    const batch = firestore.batch();
    const userRef = firestore.collection("users").doc(userId);
    batch.update(userRef, updates);

    // Also update settings doc if location/notifications flags changed
    const settingsRef = firestore.collection("settings").doc(userId);
    const settingsUpdates: Record<string, any> = {
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    if (locationEnabled !== undefined) settingsUpdates.locationServices = locationEnabled;
    if (notificationsEnabled !== undefined) settingsUpdates["notifications.push"] = notificationsEnabled;
    batch.set(settingsRef, settingsUpdates, { merge: true });

    // Also update activeProviders if user is a provider
    const userDoc = await userRef.get();
    if (userDoc.exists && userDoc.data()?.role === "provider") {
      const activeProviderRef = firestore.collection("activeProviders").doc(userId);
      const activeUpdates: Record<string, any> = {
        locationUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      if (hasValidLocation && geoPoint) activeUpdates.location = geoPoint;
      if (locationEnabled !== undefined) activeUpdates.isOnline = locationEnabled;
      batch.set(activeProviderRef, activeUpdates, { merge: true });
    }

    await batch.commit();
    return { success: true };
  }
);

interface UpdateUserEmailData {
    email: string;
}

// Update user email after phone verification
export const updateUserEmail = onCall<UpdateUserEmailData>(
  {
    region: "us-central1",
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError(
        "unauthenticated",
        "User must be authenticated"
      );
    }

    const {email} = request.data;
    const userId = request.auth.uid;

    try {
      await admin.auth().updateUser(userId, {email});

      await firestore.collection("users").doc(userId).update({
        email,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      return {success: true};
    } catch (error) {
      logger.error("Error updating email:", error);
      throw new HttpsError(
        "internal",
        "Failed to update email"
      );
    }
  }
);

interface ExtractTextData {
    imageBase64: string;
}

// Extract text from image using Google Cloud Vision
export const extractTextFromImage = onCall<ExtractTextData>(
  {
    region: "us-central1",
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError(
        "unauthenticated",
        "User must be authenticated to use OCR"
      );
    }
    // Paid Google Vision call: limited per account (rate_limits, document_ocr).
    await guardMoneyCall(request, "document_ocr");

    const {imageBase64} = request.data;

    if (!imageBase64) {
      throw new HttpsError(
        "invalid-argument",
        "Image data is required"
      );
    }

    try {
      logger.log(`Processing OCR for user: ${request.auth.uid}`);

      // Get Vision client (lazy initialization)
      const client = await getVisionClient();

      // Prepare the image for Vision API
      const visionRequest = {
        image: {
          content: imageBase64,
        },
        features: [
          {
            type: "DOCUMENT_TEXT_DETECTION",
            maxResults: 1,
          },
        ],
      };

      // Call Vision API
      const [result] = await client.annotateImage(visionRequest);
      const fullTextAnnotation = result.fullTextAnnotation;

      if (!fullTextAnnotation) {
        logger.log("No text detected in image");
        return {
          success: false,
          text: "",
          message: "No text detected in image",
        };
      }

      const extractedText = fullTextAnnotation.text;

      return {
        success: true,
        text: extractedText,
        message: "Text extracted successfully",
      };
    } catch (error: any) {
      logger.error("Vision API Error:", error);
      throw new HttpsError(
        "internal",
        "Failed to extract text from image",
        error.message
      );
    }
  }
);

// Extract date from document image using Google Cloud Vision
export const extractDateFromDocument = onCall<ExtractTextData>(
  {
    region: "us-central1",
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError(
        "unauthenticated",
        "User must be authenticated"
      );
    }
    // Paid Google Vision call: limited per account (rate_limits, document_ocr).
    await guardMoneyCall(request, "document_ocr");

    const {imageBase64} = request.data;

    if (!imageBase64) {
      throw new HttpsError(
        "invalid-argument",
        "Image data is required"
      );
    }

    try {
      logger.log(`Processing date extraction for user: ${request.auth.uid}`);

      // Get Vision client (lazy initialization)
      const client = await getVisionClient();

      // Call Vision API
      const visionRequest = {
        image: {content: imageBase64},
        features: [{type: "DOCUMENT_TEXT_DETECTION"}],
      };

      const [result] = await client.annotateImage(visionRequest);
      const text = result.fullTextAnnotation?.text || "";

      if (!text) {
        logger.log("No text detected");
        return {
          success: false,
          text: "",
          dates: [],
          message: "No text detected in image",
        };
      }

      logger.log(`Extracted text length: ${text.length} characters`);

      // Parse dates (month names, MRZ, labelled expiry) — see shared/document-dates.ts.
      const {expiryDate, source, dates} = extractExpiryDate(text);
      logger.log(`Found ${dates.length} date(s); expiry ${expiryDate ? `via ${source}` : "not found"}`);

      return {
        success: true,
        text: text,
        expiryDate,
        dates,
        message: expiryDate ?
          "Expiry date found" :
          dates.length > 0 ? `Found ${dates.length} date(s) but no expiry` : "No dates detected",
      };
    } catch (error: any) {
      logger.error("Vision API Error:", error);
      throw new HttpsError(
        "internal",
        "Failed to extract dates",
        error.message
      );
    }
  }
);

// =============================================================================
// 💰 WALLET SYSTEM & FINANCIAL LEDGER FUNCTIONS
// =============================================================================

/**
 * Verify Wallet Top-up with Paystack and credit the user/provider wallet.
 */
registerPurposeHandler("wallet_topup", makeWalletTopUpHandler({
  onCredited: async (userId, amount, balance, reference) => {
    logger.log(`💰 Wallet top-up ${reference}: +₦${amount} for ${userId} (balance ₦${balance})`);
    await sendInAppNotificationAndPush(userId, {
      title: "💳 Wallet Credited!",
      body: `Your wallet has been credited with ₦${amount.toLocaleString("en-NG")}. New balance: ₦${balance.toLocaleString("en-NG")}.`,
      category: "wallet",
      type: "wallet_topup",
      link: "/wallet",
      data: {type: "wallet_topup", reference, amount: String(amount)},
    }).catch((e) => logger.warn("Wallet topup notification error:", e));
  },
}));

setPayoutNotifier(async (uid, outcome, amount, withdrawalId) => {
  const messages = {
    paid: {title: "🏦 Withdrawal Paid", body: `₦${amount.toLocaleString("en-NG")} has been sent to your bank account.`},
    failed: {title: "⚠️ Withdrawal Failed", body: `Your ₦${amount.toLocaleString("en-NG")} withdrawal could not be completed and is back in your wallet.`},
    reversed: {title: "⚠️ Withdrawal Returned", body: `Your bank returned ₦${amount.toLocaleString("en-NG")}; it is back in your wallet.`},
  };
  await sendInAppNotificationAndPush(uid, {
    ...messages[outcome],
    category: "wallet",
    type: `withdrawal_${outcome}`,
    link: "/wallet",
    data: {withdrawalId, amount: String(amount), type: `withdrawal_${outcome}`, click_action: "OPEN_WALLET"},
  });
  const role = (await firestore.collection("users").doc(uid).get()).data()?.role;
  await sendUserEmail(uid, {
    subject: `${messages[outcome].title.replace(/^\S+\s/, "")}: ₦${amount.toLocaleString("en-NG")}`,
    title: messages[outcome].title.replace(/^\S+\s/, ""),
    emoji: outcome === "paid" ? "🏦" : "⚠️",
    paragraphs: [messages[outcome].body,
      ...(outcome === "paid" ? ["Banks can take a few minutes to show it."] : ["You can request the withdrawal again from your wallet."])],
    details: [["Amount", `₦${amount.toLocaleString("en-NG")}`], ["Reference", withdrawalId]],
    cta: {label: "Open your wallet", path: "/wallet", app: role === "provider" ? "provider" : "user"},
  });
});

/**
 * Admin action to approve a pending withdrawal request.
 */
// =============================================================================
// APP CHECK, RATE LIMITS AND ALERTS (payments/rate-limit.ts, payments/alerts.ts)
// =============================================================================

/**
 * Who gets alert emails: `config/alerts.emails` (editable without a deploy),
 * else the main admin account's email.
 * @return {Promise<string[]>} The addresses.
 */
async function alertRecipients(): Promise<string[]> {
  const configured = (await firestore.collection("config").doc("alerts").get()).data()?.emails;
  if (Array.isArray(configured) && configured.length) return configured.map(String).filter((e) => e.includes("@"));
  const adminEmail = (await admin.auth().getUser(ALERT_RECIPIENT_UID).catch(() => null))?.email;
  return adminEmail ? [adminEmail] : [];
}

// One email per new admin_alerts record; repeats within the hour only bump its count.
export const emailAdminAlert = onDocumentCreated(
  {document: `${ADMIN_ALERTS}/{alertId}`, region: "us-central1", secrets: ["EMAIL_PASSWORD"], maxInstances: 2},
  async (event) => {
    const snap = event.data;
    const alert = snap?.data();
    if (!snap || !alert) return;
    try {
      const to = await alertRecipients();
      if (!to.length) throw new Error("No alert recipients: set config/alerts.emails");
      const details = Object.entries(alert.details || {})
        .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#666">${k}</td><td>${String(typeof v === "object" ? JSON.stringify(v) : v)}</td></tr>`)
        .join("");
      await sendMailWithRetry({
        from: "EazyBuka Alerts <eazybuka@gmail.com>",
        to: to.join(","),
        subject: `[EazyBuka alert] ${alert.subject}`,
        html: `<p>${alert.message}</p>${details ? `<table style="font-size:13px">${details}</table>` : ""}` +
          `<p style="color:#666;font-size:12px">Repeats within the hour are counted on admin_alerts/${snap.id}, not emailed again.</p>`,
      });
      await snap.ref.update({emailedAt: admin.firestore.FieldValue.serverTimestamp(), emailedTo: to});
    } catch (err: any) {
      logger.error(`❌ Could not email alert ${snap.id}:`, err?.message || err);
      await snap.ref.update({emailError: String(err?.message || err)});
    }
  }
);

// =============================================================================
// CONSULTATION CARD REFUNDS (payments/consultation-refunds.ts)
// =============================================================================

setCardRefundNotifier(async (uid, kind, order) => {
  const naira = `₦${((Number(order.cardRefund?.amountKobo) || 0) / 100).toLocaleString("en-NG")}`;
  const title = String(order.consultationName || "consultation");
  await sendInAppNotificationAndPush(uid, kind === "refunded" ? {
    title: "Refund sent to your card",
    body: `${naira} for your cancelled ${title} is on its way back to your card. Banks usually take 3–10 working days to show it.`,
    category: "wallet",
    type: "consultation_card_refunded",
    data: {orderId: String(order.id || "")},
  } : {
    title: "Refund added to your wallet",
    body: `We couldn't refund ${naira} to your card for your cancelled ${title}, so it has been added to your EazyBuka wallet.`,
    category: "wallet",
    type: "consultation_refund_to_wallet",
    data: {orderId: String(order.id || "")},
  });
});

// =============================================================================
// EVENT CANCELLATION (payments/event-refunds.ts)
// =============================================================================

setRefundNotifier(async (uid, kind, order) => {
  const title = String(order.eventTitle || "Your event");
  const naira = `₦${(Number(order.grandTotal) || 0).toLocaleString("en-NG")}`;
  await sendInAppNotificationAndPush(uid, kind === "cancelled" ? {
    title: `${title} was cancelled`,
    body: `The organiser cancelled this event. Your ${naira} is being refunded to the card you paid with.`,
    category: "order",
    type: "event_cancelled",
    data: {orderId: String(order.id || ""), eventId: String(order.eventId || "")},
  } : {
    title: "Refund sent",
    body: `${naira} for ${title} is on its way back to your card. Banks usually take 3–10 working days to show it.`,
    category: "wallet",
    type: "event_refunded",
    data: {orderId: String(order.id || ""), eventId: String(order.eventId || "")},
  });
  if (kind === "cancelled") {
    await sendUserEmail(uid, {
      subject: `Cancelled: ${title}`,
      title: `${title} was cancelled`,
      emoji: "📅",
      paragraphs: [
        "The organiser cancelled this event, so your ticket is no longer valid.",
        `Your ${naira} is being refunded to the card you paid with. Banks usually take 3–10 working days to show it.`,
      ],
      details: [["Event", title], ["Refund", naira]],
      cta: {label: "View your orders", path: "/order", app: "user"},
    });
  }
});

// Organiser (or an admin) cancels an event: buyers are refunded to their cards, the organiser isn't paid.
export const cancelEvent = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"], cors: true, timeoutSeconds: 300},
  async (request) => {
    await guardMoneyCall(request, "event_cancel");
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
    const {eventId, reason} = request.data || {};
    if (!eventId) throw new HttpsError("invalid-argument", "eventId is required");

    const event = (await firestore.collection("events").doc(String(eventId)).get()).data();
    if (!event) throw new HttpsError("not-found", "Event not found");
    const isOrganiser = event.providerId === request.auth.uid || event.userId === request.auth.uid;
    const isAdmin = !isOrganiser && await verifyAdminAuth(request);
    if (!isOrganiser && !isAdmin) throw new HttpsError("permission-denied", "Only the event's organiser or an admin can cancel it");

    try {
      const queued = await cancelEventAndQueueRefunds(firestore, String(eventId), {type: isOrganiser ? "organiser" : "admin", id: request.auth.uid}, String(reason || ""));
      // Start the first refunds now; the 15-minute sweep picks up the rest and any retries.
      const orders = await firestore.collection("eventOrders").where("eventId", "==", String(eventId)).where("refundStatus", "==", "queued").limit(25).get();
      let started = 0;
      for (const doc of orders.docs) {
        try {
          if (["processing", "refunded"].includes(await startOrderRefund(firestore, doc.id))) started++;
        } catch (err) {
          logger.error(`❌ cancelEvent: refund for ${doc.id} will be retried by the sweep:`, err);
        }
      }
      logger.log(`🚫 Event ${eventId} cancelled by ${isOrganiser ? "organiser" : "admin"} ${request.auth.uid}: ${queued} order(s) to refund, ${started} started`);
      return {success: true, ordersToRefund: queued, refundsStarted: started};
    } catch (err) {
      throw treasuryError("cancelEvent", err);
    }
  }
);

// =============================================================================
// TREASURY (admin) — ledger reads, reconciliation exceptions and two-person
// adjustments. Logic lives in payments/treasury.ts, reconciliation.ts and
// adjustments.ts; these wrappers only check the caller is an admin.
// =============================================================================

export const getTreasuryOverview = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true},
  async (request) => {
    await requireAdmin(request);
    try {
      return await getTreasurySummary(firestore);
    } catch (err) {
      throw treasuryError("getTreasuryOverview", err);
    }
  }
);

export const getLedgerEntries = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    await requireAdmin(request);
    const {accountId, ownerId, limit, startAfter} = request.data || {};
    try {
      return await getAccountLedger(firestore, {accountId, ownerId, limit, startAfter});
    } catch (err) {
      throw treasuryError("getLedgerEntries", err);
    }
  }
);

export const runLedgerReconciliationNow = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true, timeoutSeconds: 540},
  async (request) => {
    await guardMoneyCall(request, "admin_reconcile");
    await requireAdmin(request);
    try {
      return await runLedgerReconciliation(firestore);
    } catch (err) {
      throw treasuryError("runLedgerReconciliationNow", err);
    }
  }
);

export const resolveLedgerException = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    await guardMoneyCall(request, "admin_money");
    const adminUid = await requireAdmin(request);
    const {exceptionId, resolution} = request.data || {};
    if (!exceptionId) throw new HttpsError("invalid-argument", "exceptionId is required");
    try {
      await resolveException(firestore, String(exceptionId), adminUid, String(resolution || ""));
      return {success: true};
    } catch (err) {
      throw treasuryError("resolveLedgerException", err);
    }
  }
);

export const proposeLedgerAdjustment = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    await guardMoneyCall(request, "admin_money");
    const adminUid = await requireAdmin(request);
    const {description, reason, entries, mode} = request.data || {};
    try {
      const adjustmentId = await proposeAdjustment(firestore, adminUid, {description, reason, entries, mode});
      return {adjustmentId};
    } catch (err) {
      throw treasuryError("proposeLedgerAdjustment", err);
    }
  }
);

export const approveLedgerAdjustment = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    await guardMoneyCall(request, "admin_money");
    const adminUid = await requireAdmin(request);
    const {adjustmentId} = request.data || {};
    if (!adjustmentId) throw new HttpsError("invalid-argument", "adjustmentId is required");
    try {
      const journalId = await approveAdjustment(firestore, adminUid, String(adjustmentId));
      return {journalId};
    } catch (err) {
      throw treasuryError("approveLedgerAdjustment", err);
    }
  }
);

export const rejectLedgerAdjustment = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    await guardMoneyCall(request, "admin_money");
    const adminUid = await requireAdmin(request);
    const {adjustmentId, note} = request.data || {};
    if (!adjustmentId) throw new HttpsError("invalid-argument", "adjustmentId is required");
    try {
      await rejectAdjustment(firestore, adminUid, String(adjustmentId), String(note || ""));
      return {success: true};
    } catch (err) {
      throw treasuryError("rejectLedgerAdjustment", err);
    }
  }
);
