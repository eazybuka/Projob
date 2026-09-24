import * as crypto from "crypto";
import * as admin from "firebase-admin";
import { setGlobalOptions } from "firebase-functions/v2/options";
import { onDocumentCreated, onDocumentUpdated } from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall } from "firebase-functions/https";
import { HttpsError } from "firebase-functions/v2/https";
import { StreamClient } from "@stream-io/node-sdk";
import axios from "axios";
import * as nodemailer from "nodemailer";
import { ImageAnnotatorClient } from "@google-cloud/vision";

// Cap max instances across every function. 2nd-gen functions reserve CPU on Cloud
// Run, and the region's "total allowable CPU" quota = sum of (maxInstances × cpu)
// over all functions. As the function count grew (~26 in source + 5 orphaned
// deployed functions still in the project), a cap of 5 tipped the region over
// quota during deploy — each function briefly runs old+new revisions at once,
// doubling demand — and initializeConsultationPayment / notifyUserOnExpertAcceptance
// / submitReview failed to update. 2 keeps total vCPU well under quota and is
// still plenty here (each 2nd-gen instance serves ~80 concurrent requests).
setGlobalOptions({ maxInstances: 2 });

admin.initializeApp();

const firestore = admin.firestore();
firestore.settings({
    ignoreUndefinedProperties: true,
});


const DEMO_MODE = false;

// Doorstep Start-OTP: a code the customer reads off their screen and hands to
// the provider in person to prove the provider is physically on-site before
// a service can be marked started. Must NOT be readable by the provider (see
// orderSecrets below), must expire, and must be rate-limited against guessing.
const START_OTP_TTL_MS = 72 * 60 * 60 * 1000; // 72h — comfortably covers any scheduled service window
const START_OTP_MAX_ATTEMPTS = 5;

function generateStartOtp(): string {
    return crypto.randomInt(100000, 1000000).toString();
}

// Maximum straight-line distance (km) a provider may be from the user and still
// be notified about a request. Providers farther than this are considered
// "not nearby" and are skipped. Matches the 50km radius on the client.
const MAX_DISTANCE_KM = 50;

// Frontend origins Paystack is allowed to redirect back to after payment.
// localhost (any port) is always accepted for local development; production
// origins come from ALLOWED_ORIGINS (comma-separated) or APP_URL. Set APP_URL
// (or ALLOWED_ORIGINS) to your Vercel URL in the deployed function's env.
const PRODUCTION_ORIGINS = (process.env.ALLOWED_ORIGINS || process.env.APP_URL || "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);

/**
 * Build the Paystack callback_url from the client-supplied origin, validated
 * against an allowlist so it can't be turned into an open redirect.
 *  - Local dev (http://localhost:5173) → redirects back to localhost.
 *  - Production (your Vercel origin, listed in APP_URL/ALLOWED_ORIGINS) → Vercel.
 *  - Missing / unrecognised origin → falls back to the first production origin.
 */
function resolveCallbackUrl(requestedOrigin?: string): string {
    const origin = (requestedOrigin || "").trim().replace(/\/+$/, "");
    const isLocalhost = /^https?:\/\/localhost(:\d+)?$/.test(origin);
    const isAllowed = isLocalhost || PRODUCTION_ORIGINS.includes(origin);
    const chosen = isAllowed ? origin : (PRODUCTION_ORIGINS[0] || "http://localhost:5173");
    logger.log(`💳 callback_url resolved to ${chosen}/payment/callback (from origin="${origin}", allowed=${isAllowed})`);
    return `${chosen}/payment/callback`;
}

// Gmail transporter for transactional email. Secrets read lazily at runtime.
let emailTransporter: ReturnType<typeof nodemailer.createTransport> | null = null;
function getEmailTransporter(): ReturnType<typeof nodemailer.createTransport> {
    if (!emailTransporter) {
        emailTransporter = nodemailer.createTransport({
            service: "gmail",
            auth: {
                user: "eazybuka@gmail.com",
                pass: process.env.EMAIL_PASSWORD || "",
            },
        });
    }
    return emailTransporter;
}

const TRANSIENT_MAIL_ERROR_CODES = new Set(["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ESOCKET", "EAI_AGAIN"]);

function isTransientMailError(error: any): boolean {
    if (error?.code && TRANSIENT_MAIL_ERROR_CODES.has(error.code)) return true;
    // SMTP 4xx = temporary (throttling/greylisting) -> retry. 5xx = permanent -> don't.
    if (typeof error?.responseCode === "number") return error.responseCode >= 400 && error.responseCode < 500;
    return false;
}

// Retries only transient failures (network blips, SMTP 4xx). Permanent failures
// (bad auth, invalid recipient) fail fast — retrying those just delays the same
// error and risks the Gmail account being flagged for repeated bad auth attempts.
async function sendMailWithRetry(mailOptions: Parameters<ReturnType<typeof nodemailer.createTransport>["sendMail"]>[0]): Promise<void> {
    const backoffMs = [1000, 3000, 9000];
    for (let attempt = 0; ; attempt++) {
        try {
            await getEmailTransporter().sendMail(mailOptions);
            return;
        } catch (error: any) {
            if (attempt >= backoffMs.length || !isTransientMailError(error)) throw error;
            logger.log(`✉️ sendMail transient failure (attempt ${attempt + 1}/${backoffMs.length + 1}), retrying in ${backoffMs[attempt]}ms:`, error.message);
            await new Promise((resolve) => setTimeout(resolve, backoffMs[attempt]));
        }
    }
}

const EMAIL_RATE_LIMIT_COOLDOWN_MS = 60 * 1000; // matches the client's existing 60s OTP resend cooldown
const EMAIL_RATE_LIMIT_FINGERPRINT_DAILY_CAP = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

// Throws HttpsError('resource-exhausted', ...) if the recipient (and, if given,
// the device fingerprint) has sent this email type too recently or too often
// today. Two independent counters so a device spamming many different emails
// is caught even though each individual recipient is under their own cap.
async function checkEmailRateLimit(
    type: string,
    recipientKey: string,
    recipientDailyCap: number,
    fingerprintId?: string
): Promise<void> {
    const now = Date.now();

    const checkAndBump = async (docId: string, dailyCap: number) => {
        const ref = firestore.collection("emailRateLimits").doc(docId);
        await firestore.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const data = snap.data();

            if (data?.lastSentAt && now - data.lastSentAt < EMAIL_RATE_LIMIT_COOLDOWN_MS) {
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

// Send automated payment request email when provider accepts a booking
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
        const appUrl = PRODUCTION_ORIGINS[0] || "https://eazybuka.com";
        const paymentUrl = `${appUrl}/services/payment-summary?requestId=${requestId}`;

        const mailOptions = {
            from: "Projob <eazybuka@gmail.com>",
            to: userEmail,
            subject: "🎉 Provider Matched! Complete your payment to confirm your booking - Projob",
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
                    <p style="font-size: 12px; color: #94a3b8; text-align: center; margin-top: 16px;">Protected by Projob Escrow. Funds are released only after your service is completed and approved.</p>
                  </div>
                  <div class="footer">
                    &copy; ${new Date().getFullYear()} Projob Inc. All rights reserved.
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

// Send automated payment reminder email during scheduler countdown
async function sendPaymentReminderEmail(
    userEmail: string,
    userName: string,
    requestId: string,
    remainingText: string
): Promise<void> {
    try {
        const appUrl = PRODUCTION_ORIGINS[0] || "https://eazybuka.com";
        const paymentUrl = `${appUrl}/services/payment-summary?requestId=${requestId}`;

        const mailOptions = {
            from: "Projob <eazybuka@gmail.com>",
            to: userEmail,
            subject: "⏰ Action Required: Complete payment for your Projob booking",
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
                    <p>You have <strong>${remainingText}</strong> remaining to complete payment for your Projob service booking.</p>
                    <p>If payment is not completed within this time, your reserved service provider will be released and the booking will be automatically cancelled.</p>
                    <a href="${paymentUrl}" class="btn">Pay Now to Confirm Booking →</a>
                  </div>
                  <div class="footer">
                    &copy; ${new Date().getFullYear()} Projob Inc.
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
const TIMING = DEMO_MODE
    ? {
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
    }
    : {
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

// The admin account that receives dispute alerts. Mirrors the isAdmin() uid in
// firestore.rules; keep the two in sync.
const ADMIN_UID = "hrYD5ThwGlR43wNRQtR9hG0Dsv13";

// =============================================================================
// Consultation hours-based pricing (spec 0004). Authoritative; the client mirror
// lives in src/lib/consultation-pricing.ts — keep the two in sync.
// =============================================================================
const CONSULTATION_VAT = 0.075;      // Nigerian VAT, same rate as services.
const MIN_HOURS = 1;                 // Bounds on booked hours (dialog + server).
const MAX_HOURS = 8;
// Fallback naira/hour when a field has no consultationRatePerHour authored.
// Placeholder until per-field rates are set in admin/expert tooling (migration
// phase 3); a field left unset silently bills this default.
const DEFAULT_CONSULTATION_RATE = 5000;

// The single window an expert has to accept a consultation request. Shared by
// the incomingConsultations expiresAt (Function 1) AND the no-experts sweep
// (notifyUserNoFieldExperts), so the two never disagree (spec 0004 invariant).
const MATCH_WINDOW_MS = 1 * 60 * 1000; // 1 minute

// hours × ratePerHour × (1 + VAT). `quotedAmount` is rounded to the nearest
// whole naira exactly once, here at create time; every later step reads that
// stored integer (Paystack kobo and the order total), never re-rounds.
function computeConsultationQuote(hours: number, ratePerHour: number): {
    quotedSubtotal: number;
    quotedVat: number;
    quotedAmount: number;
} {
    const quotedSubtotal = hours * ratePerHour;
    const quotedVat = quotedSubtotal * CONSULTATION_VAT;
    const quotedAmount = Math.round(quotedSubtotal + quotedVat);
    return { quotedSubtotal, quotedVat, quotedAmount };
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

async function sendPushNotification(
    userId: string,
    fcmToken: string,
    title: string,
    body: string,
    data: Record<string, string>,
    channelId = "booking_updates"
): Promise<void> {
    try {
        await admin.messaging().send({
            notification: { title, body },
            data,
            token: fcmToken,
            android: {
                priority: "high",
                notification: { sound: "default", priority: "high", channelId },
            },
            apns: {
                payload: { aps: { sound: "default", badge: 1, contentAvailable: true } },
                headers: { "apns-priority": "10" },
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

// West Africa Time, fixed (no DST). Nigeria market offset used for scheduling and curfew.
const WAT_OFFSET = "+01:00";

function parseServiceDateTime(preferredDate: any, preferredTime: string): Date | null {
    try {
        let datePart = "";
        if (typeof preferredDate === "string") {
            datePart = preferredDate.slice(0, 10);
        } else if (preferredDate?.toDate) {
            const d = preferredDate.toDate();
            const watTime = new Date(d.getTime() + 60 * 60 * 1000);
            datePart = watTime.toISOString().slice(0, 10);
        } else if (preferredDate instanceof Date) {
            const watTime = new Date(preferredDate.getTime() + 60 * 60 * 1000);
            datePart = watTime.toISOString().slice(0, 10);
        } else {
            return null;
        }

        if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;

        if (!preferredTime) {
            const d = new Date(`${datePart}T00:00:00${WAT_OFFSET}`);
            return isNaN(d.getTime()) ? null : d;
        }

        const timeMatch = preferredTime.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
        if (!timeMatch) {
            const d = new Date(`${datePart}T00:00:00${WAT_OFFSET}`);
            return isNaN(d.getTime()) ? null : d;
        }

        let hours = parseInt(timeMatch[1], 10);
        const minutes = parseInt(timeMatch[2], 10);
        const meridiem = timeMatch[3]?.toUpperCase();

        if (meridiem === "PM" && hours < 12) hours += 12;
        if (meridiem === "AM" && hours === 12) hours = 0;

        const hh = String(hours).padStart(2, "0");
        const mm = String(minutes).padStart(2, "0");
        const d = new Date(`${datePart}T${hh}:${mm}:00${WAT_OFFSET}`);
        return isNaN(d.getTime()) ? null : d;
    } catch {
        return null;
    }
}

// =============================================================================
// Booking curfew (10 PM to 6 AM). Bookings are only allowed within the 6:00 AM
// to 10:00 PM window in the app's market (Nigeria, WAT). Mirrors src/lib/curfew.ts
// on the client; enforced here so it can't be bypassed.
// See docs/specs/0002-booking-curfew.md.
// =============================================================================
const CURFEW_END_MIN = 22 * 60; // 22:00, inclusive
const DAY_START_MIN = 6 * 60; // 06:00, bookings open
// Mirrors packages/shared/src/consultation-window.ts — keep both in sync.
const CALL_JOIN_EARLY_GRACE_MIN = 10;

function parseDurationToMinutes(duration: string): number {
    if (!duration) return 0;
    let minutes = 0;
    const h = duration.match(/(\d+)\s*h/);
    if (h) minutes += parseInt(h[1], 10) * 60;
    const m = duration.match(/(\d+)\s*min/);
    if (m) minutes += parseInt(m[1], 10);
    return minutes;
}

function minutesToTimeStr(total: number): string {
    const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(total)));
    return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

// Build the exact instant for a WAT wall-clock date + time. `dateInput` may be a
// plain "YYYY-MM-DD" (service requests) or a full ISO string (consultation metadata).
function toWatInstant(dateInput: string, timeStr: string): Date | null {
    if (!dateInput || !timeStr) return null;
    const datePart = dateInput.slice(0, 10);
    const tm = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !tm) return null;
    const hh = tm[1].padStart(2, "0");
    const d = new Date(`${datePart}T${hh}:${tm[2]}:00${WAT_OFFSET}`);
    return isNaN(d.getTime()) ? null : d;
}

// Returns a human error message if the booking breaks the curfew, else null.
//   'finish-by' (services)               → start + durationMin must be <= 22:00
//   'start-by'  (physical consultations) → start must be <= 22:00
// Also rejects a time already in the past (beyond a small grace).
function curfewViolation(
    dateInput: string,
    timeStr: string,
    mode: "finish-by" | "start-by",
    durationMin = 0,
): string | null {
    const tm = /^(\d{1,2}):(\d{2})$/.exec((timeStr || "").trim());
    if (!tm) return "Please provide a valid time.";
    const startMin = parseInt(tm[1], 10) * 60 + parseInt(tm[2], 10);
    if (startMin > 24 * 60 - 1) return "Please provide a valid time.";

    const inst = toWatInstant(dateInput, timeStr);
    if (inst && inst.getTime() < Date.now() - 5 * 60 * 1000) {
        return "That time has already passed.";
    }

    if (startMin < DAY_START_MIN) {
        return "Bookings open at 6:00 AM. Please pick a later time.";
    }

    if (mode === "finish-by") {
        if (startMin + durationMin > CURFEW_END_MIN) {
            return "Bookings must finish by 10:00 PM. Please pick an earlier time.";
        }
    } else if (startMin > CURFEW_END_MIN) {
        return "Physical consultations must start by 10:00 PM.";
    }
    return null;
}

// =============================================================================
// FUNCTION 1: Notify nearby providers when a service request is created
// =============================================================================
export const notifyNearbyProviders = onDocumentCreated(
    { document: "serviceRequests/{requestId}", region: "us-central1" },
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
            const providersSnapshot = await firestore
                .collection("users")
                .where("role", "==", "provider")
                .get();

            logger.log(
                `👥 Provider query returned ${providersSnapshot.size} provider(s) for request ${requestId}`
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

            let matchedCount = 0;
            const notifications: Promise<any>[] = [];
            const providerRequests: Promise<any>[] = [];
            let notifiedCount = 0;
            const skipReasons: Record<string, number> = {};
            const skip = (providerId: string, reason: string) => {
                skipReasons[reason] = (skipReasons[reason] || 0) + 1;
                logger.log(`⏭️ Provider ${providerId} skipped: ${reason}`);
            };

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

                const distance = calculateDistance(
                    request.userLocation.latitude,
                    request.userLocation.longitude,
                    provider.location.latitude,
                    provider.location.longitude
                );

                // Proximity gate: only notify providers within MAX_DISTANCE_KM of the user.
                if (distance > MAX_DISTANCE_KM) {
                    skip(providerId, `too far (${distance.toFixed(1)}km > ${MAX_DISTANCE_KM}km)`);
                    continue;
                }

                const providerServicesDoc = await firestore.collection("services").doc(providerId).get();
                if (!providerServicesDoc.exists) {
                    skip(providerId, "no services/{providerId} document");
                    continue;
                }

                const providerServicesData = providerServicesDoc.data();
                // `verified === true` is the source of truth that a provider's services are
                // approved and bookable. We intentionally do NOT also require `verifying` to be
                // falsy: the provider app leaves `verifying: true` set even after verification
                // completes (a stale flag), which was excluding fully-verified providers.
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

                const offersService = request.services.some((s: any) =>
                    checkServiceMatch(s, verifiedServices)
                );
                if (!offersService) {
                    skip(providerId, "no matching service (checkServiceMatch=false)");
                    continue;
                }

                logger.log(`✅ Provider ${providerId} matched (distance ${distance.toFixed(1)}km)`);
                matchedCount++;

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
                    distance: Math.round(distance * 10) / 10,
                    userLocation: request.userLocation,
                    userAddress: request.userAddress || "",
                    preferredDate: request.preferredDate,
                    preferredTime: request.preferredTime,
                    additionalNotes: request.additionalNotes || "",
                    status: "pending",
                    paymentStatus: "unpaid",
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    // 60 seconds: an unaccepted request should fail fast for a live
                    // dispatch feel. autoExpireRequests sweeps these once a minute and
                    // the provider client also drops any card past its expiresAt.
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

                if (provider.fcmToken && provider.notificationsEnabled !== false) {
                    const serviceName = request.services[0]?.subServiceName || "a service";
                    notifications.push(
                        sendPushNotification(
                            providerId,
                            provider.fcmToken,
                            "🔔 New Service Request!",
                            `${request.userName} needs ${serviceName} - ₦${request.totalAmount.toLocaleString()}`,
                            {
                                requestId,
                                type: "service_request",
                                userId: request.userId,
                                userName: request.userName,
                                totalAmount: request.totalAmount.toString(),
                                distance: distance.toFixed(1),
                                serviceName,
                                click_action: "OPEN_REQUEST_DETAILS",
                            },
                            "service_requests"
                        ).then(() => notifiedCount++)
                    );
                }
            }

            await Promise.all([...notifications, ...providerRequests]);

            logger.log(
                `📊 Request ${requestId} summary: ${providersSnapshot.size} providers scanned, ` +
                `${matchedCount} matched, ${notifiedCount} push-notified. ` +
                `Skips: ${JSON.stringify(skipReasons)}`
            );

            await firestore.collection("serviceRequests").doc(requestId).update({
                notifiedProvidersCount: matchedCount,
                notificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
                status: matchedCount > 0 ? "pending" : "no_providers_available",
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
    { document: "users/{providerId}/incomingBookings/{requestId}", region: "us-central1", secrets: ["EMAIL_PASSWORD"] },
    async (event) => {
        const beforeData = event.data?.before.data();
        const afterData = event.data?.after.data();
        if (!beforeData || !afterData) return;

        const { providerId, requestId } = event.params;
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

            if (userData.fcmToken) {
                await sendPushNotification(
                    afterData.userId,
                    userData.fcmToken,
                    "✅ Service Accepted!",
                    `${providerName} accepted your request! Please complete payment to confirm your booking.`,
                    { requestId, providerId, providerName, type: "request_accepted", click_action: "OPEN_BOOKING_DETAILS" }
                );
            }

            // Also dispatch transactional email to customer (best-effort, won't abort if email not configured)
            if (userData.email) {
                try {
                    const serviceTitle = Array.isArray(afterData.services)
                        ? afterData.services.map((s: any) => s.subServiceName || s.serviceName).join(", ")
                        : "Requested Service";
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
    { region: "us-central1", secrets: ["EMAIL_PASSWORD"] },
    async (request) => {
        try {
            if (!request.auth) throw new Error("You must be authenticated to accept a booking");
            const providerId = request.auth.uid;
            const { requestId } = request.data || {};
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
                }, { merge: true });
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

                if (userData?.fcmToken) {
                    await sendPushNotification(
                        reqData.userId,
                        userData.fcmToken,
                        "✅ Service Accepted!",
                        `${providerName} accepted your request! Please complete payment to confirm your booking.`,
                        { requestId, providerId, type: "request_accepted", click_action: "OPEN_BOOKING_DETAILS" }
                    );
                }

                if (userData?.email) {
                    try {
                        const serviceTitle = Array.isArray(reqData.services)
                            ? reqData.services.map((s: any) => s.subServiceName || s.serviceName).join(", ")
                            : "Requested Service";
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
            return { success: true, requestId, status: "accepted" };
        } catch (error: any) {
            logger.error("❌ acceptServiceBooking error:", error);
            throw new Error(error.message || "Failed to accept booking");
        }
    }
);

// =============================================================================
// FUNCTION 3: Auto-expire old incoming booking requests
// =============================================================================
export const autoExpireRequests = onSchedule(
    { schedule: "every 1 minutes", region: "us-central1", timeZone: "Africa/Lagos" },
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

            // 2) Sweep parent serviceRequests still "pending" ~60s+ after creation.
            //    createdAt is stamped synchronously in createServiceRequest, so it is
            //    always present; notificationSentAt is written later and may be absent,
            //    so it is not the source of truth here. This absorbs the old
            //    notifyUserNoProviders trigger, which never fired reliably.
            const staleThreshold = admin.firestore.Timestamp.fromMillis(Date.now() - 60 * 1000);
            const stalePendingSnapshot = await firestore
                .collection("serviceRequests")
                .where("status", "==", "pending")
                .where("createdAt", "<=", staleThreshold)
                .get();

            for (const reqDoc of stalePendingSnapshot.docs) {
                const requestId = reqDoc.id;
                const data = reqDoc.data();

                // Already handled (also guards two overlapping sweep runs).
                if (data.noProvidersNotificationSent === true) continue;

                // Load-bearing re-check: a provider may have accepted in the last
                // second while their notifyUserOnAcceptance trigger is still
                // propagating. Never cancel a request any copy has accepted/confirmed.
                const acceptedSnapshot = await firestore
                    .collectionGroup("incomingBookings")
                    .where("requestId", "==", requestId)
                    .where("status", "in", ["accepted", "confirmed"])
                    .limit(1)
                    .get();
                if (!acceptedSnapshot.empty) continue;

                // Move any still-pending provider copies to expired.
                const pendingCopies = await firestore
                    .collectionGroup("incomingBookings")
                    .where("requestId", "==", requestId)
                    .where("status", "==", "pending")
                    .get();
                await Promise.all(
                    pendingCopies.docs.map((d) =>
                        d.ref.update({
                            status: "expired",
                            expiredReason: "No provider accepted in time",
                            expiredAt: admin.firestore.FieldValue.serverTimestamp(),
                            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                        })
                    )
                );

                // Notify the user once.
                const userDoc = await firestore.collection("users").doc(data.userId).get();
                const userData = userDoc.data();
                if (userData?.fcmToken) {
                    await sendPushNotification(
                        data.userId, userData.fcmToken,
                        "⏰ No Provider Available",
                        "No providers are currently available for your request. Please try again later.",
                        { requestId, type: "no_providers_available", click_action: "OPEN_SERVICE_REQUEST" }
                    );
                }

                await reqDoc.ref.update({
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
    { document: "serviceRequests/{requestId}", region: "us-central1" },
    async () => {
        return;
    }
);

// =============================================================================
// FUNCTION 5: Payment Timeout Enforcer
// =============================================================================
export const enforcePaymentTimeout = onSchedule(
    { schedule: TIMING.SCHEDULER_PAYMENT, region: "us-central1", timeZone: "Africa/Lagos", secrets: ["EMAIL_PASSWORD"] },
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
            const count = typeof data.paymentReminderCount === "number"
                ? data.paymentReminderCount
                : (data.paymentReminderSent === true ? 1 : 0);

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

                const userDoc = await firestore.collection("users").doc(data.userId).get();
                const userData = userDoc.data();
                if (userData?.fcmToken) {
                    await sendPushNotification(data.userId, userData.fcmToken, "❌ Booking Cancelled",
                        "Your booking has been cancelled because payment was not completed in time.",
                        { requestId, type: "booking_cancelled_no_payment", click_action: "OPEN_HOME" }
                    );
                }

                if (data.acceptedBy) {
                    const providerDoc = await firestore.collection("users").doc(data.acceptedBy).get();
                    const providerData = providerDoc.data();
                    if (providerData?.fcmToken) {
                        await sendPushNotification(data.acceptedBy, providerData.fcmToken, "❌ Booking Cancelled",
                            "A booking has been cancelled because the customer did not complete payment.",
                            { requestId, type: "booking_cancelled_no_payment", click_action: "OPEN_HOME" }
                        );
                    }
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

// Send one payment reminder push and email to the user, telling them how long they have left.
async function sendPaymentReminder(userId: string, requestId: string, remainingText: string): Promise<void> {
    const userDoc = await firestore.collection("users").doc(userId).get();
    const userData = userDoc.data();
    if (!userData) return;

    if (userData.fcmToken) {
        await sendPushNotification(
            userId, userData.fcmToken,
            "⏰ Payment Reminder",
            `Please complete payment — you have ${remainingText} remaining or it will be cancelled.`,
            { requestId, type: "payment_reminder", click_action: "OPEN_PAYMENT" }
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
    { schedule: TIMING.SCHEDULER_REMINDER, region: "us-central1", timeZone: "Africa/Lagos" },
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
                    { requestId, type: "provider_service_reminder", userName: data.userName || "", serviceName, serviceTime: timeLabel, click_action: "OPEN_BOOKING_DETAILS" }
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
    { region: "us-central1" },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("You must be signed in to book a service.");

            const userId = request.auth.uid;
            const {
                userName, userEmail, userPhone, userProfileImage,
                userLocation, userAddress,
                cartIds, services, totalAmount,
                preferredDate, preferredTime,
                additionalNotes, promoCode,
            } = request.data || {};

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
                status: "pending",
                paymentStatus: "unpaid",
                noProvidersNotificationSent: false,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            logger.log(`✅ Service request created: ${requestId} by user ${userId}`);
            return { success: true, requestId };
        } catch (error: any) {
            logger.error("❌ createServiceRequest error:", error);
            throw new Error(error.message || "Failed to create service request.");
        }
    }
);

export const initializePayment = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"] },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");

            const userId = request.auth.uid;
            const { requestId, cartIds, email, metadata, origin } = request.data;
            if (!requestId || !email) throw new Error("Missing required payment data: requestId and email are required");

            // Server-authoritative price calculation (AC-1 / Security):
            // Never trust client-supplied amount. Look up the verified service request doc.
            const requestDoc = await firestore.collection("serviceRequests").doc(requestId).get();
            if (!requestDoc.exists) throw new Error("Service request not found");
            const requestData = requestDoc.data()!;

            if (requestData.userId !== userId) {
                throw new Error("Unauthorized: you do not own this service request");
            }
            if (requestData.status !== "accepted" && requestData.status !== "confirmed") {
                throw new Error(`Cannot pay for request in status '${requestData.status}'`);
            }

            const servicesList: any[] = Array.isArray(requestData.services) ? requestData.services : [];
            const servicesSubtotal = servicesList.reduce((acc: number, s: any) => acc + (Number(s?.price) || 0), 0) || Number(requestData.totalAmount) || 0;
            const distance = Number(requestData.acceptedByDistance) || 0;
            // Transport formula: ₦1000 base + ₦50/km
            const transportCost = 1000 + Math.round(distance * 50);
            const subtotal = servicesSubtotal + transportCost;
            const vat = Math.round(subtotal * 0.075);
            const authoritativeTotal = subtotal + vat;

            const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";

            const response = await axios.post(
                "https://api.paystack.co/transaction/initialize",
                {
                    email,
                    amount: authoritativeTotal * 100, // In kobo
                    currency: "NGN",
                    reference: `${requestId}_${Date.now()}`,
                    callback_url: resolveCallbackUrl(origin),
                    metadata: {
                        userId, requestId, cartIds: cartIds || requestData.cartIds || [],
                        custom_fields: [{ display_name: "Service Request", variable_name: "request_id", value: requestId }],
                        servicesSubtotal,
                        transportCost,
                        vat,
                        authoritativeTotal,
                        ...metadata,
                    },
                    channels: ["card", "bank", "ussd", "qr", "mobile_money", "bank_transfer"],
                },
                { headers: { Authorization: `Bearer ${paystackSecretKey}`, "Content-Type": "application/json" } }
            );

            if (response.data.status) {
                await firestore.collection("payments").doc(response.data.data.reference).set({
                    userId, requestId, cartIds: cartIds || requestData.cartIds || [],
                    amount: authoritativeTotal,
                    reference: response.data.data.reference,
                    access_code: response.data.data.access_code,
                    status: "pending",
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                return {
                    success: true,
                    authorization_url: response.data.data.authorization_url,
                    access_code: response.data.data.access_code,
                    reference: response.data.data.reference,
                    amount: authoritativeTotal,
                };
            } else {
                throw new Error("Failed to initialize payment with Paystack");
            }
        } catch (error: any) {
            logger.error("❌ initializePayment error:", error);
            throw new Error(error.message || "Failed to initialize payment");
        }
    }
);

// =============================================================================
// FUNCTION 8: Verify Paystack Payment + Create Order
//
// On successful payment verification:
//   1. Updates serviceRequests  → status: "confirmed", paymentStatus: "paid"
//   2. Updates incomingBookings → status: "confirmed", paymentStatus: "paid"
//   3. Creates orders/{orderId} document   ← NEW
//   4. Notifies provider of payment
//   5. Deletes cart items
//
// orders document fields:
// ─────────────────────────────────────────────────────────────────────────────
//  bookingId        string   — the requestId, ties back to serviceRequests
//  trackOrderId     string   — the order doc's own Firestore ID.
//                             Use this to navigate to /orders/:trackOrderId
//                             and listen with onSnapshot for realtime updates.
//  orderType        string   — "service" | "event" | "course"
//  orderStatus      string   — "confirmed" | "provider_en_route" |
//                             "service_started" | "completed" | "approved"
//  paymentStatus    string   — "paid"
//  service          object   — { serviceName, subcategoryName, subServiceName,
//                               price, duration, serviceId, subcategoryId, subServiceId }
//  duration         string   — e.g. "2h"
//  totalAmount      number
//  dueDate          Timestamp — parsed from preferredDate + preferredTime
//  preferredDate    string
//  preferredTime    string
//  userId           string
//  userName         string
//  userPhone        string
//  userEmail        string
//  userProfileImage string
//  providerId       string
//  providerName     string
//  providerPhone    string
//  providerEmail    string
//  providerProfileImage string
//  providerRating   number
//  location         string   — userAddress
//  userLocation     object   — { latitude, longitude }
//  paymentReference string
//  additionalNotes  string
//  rating           null     — filled after service approved
//  review           null
//  statusHistory    object   — { confirmed: Timestamp, provider_en_route: Timestamp, ... }
//  createdAt        Timestamp
//  updatedAt        Timestamp
// =============================================================================
export const verifyPayment = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"] },
    async (request) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");

            const { reference } = request.data;
            if (!reference) throw new Error("Payment reference is required");

            const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";

            const response = await axios.get(
                `https://api.paystack.co/transaction/verify/${reference}`,
                { headers: { Authorization: `Bearer ${paystackSecretKey}` } }
            );

            if (response.data.status && response.data.data.status === "success") {
                const paymentDoc = await firestore.collection("payments").doc(reference).get();
                if (!paymentDoc.exists) throw new Error("Payment record not found");

                const paymentData = paymentDoc.data()!;
                const { requestId, cartIds } = paymentData;


                if (paymentData.status === "success" && paymentData.orderId) {
                    logger.log(`⚠️ Payment ${reference} already verified — returning existing order ${paymentData.orderId}`);
                    return {
                        success: true,
                        message: "Payment already verified",
                        requestId,
                        orderId: paymentData.orderId,
                        trackOrderId: paymentData.orderId,
                    };
                }

                // 1. Update payment record
                await firestore.collection("payments").doc(reference).update({
                    status: "success",
                    verifiedAt: admin.firestore.FieldValue.serverTimestamp(),
                    paystackResponse: response.data.data,
                });

                // 2. Update service request
                await firestore.collection("serviceRequests").doc(requestId).update({
                    status: "confirmed",
                    paymentStatus: "paid",
                    paymentReference: reference,
                    paymentCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
                    providerReminderSent: false,
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                // 3. Fetch full service request to build the order
                const requestDoc = await firestore.collection("serviceRequests").doc(requestId).get();
                const requestData = requestDoc.data();
                if (!requestData) throw new Error("Service request not found");

                // 4. Update provider's incomingBookings
                if (requestData.acceptedBy) {
                    await firestore
                        .collection("users")
                        .doc(requestData.acceptedBy)
                        .collection("incomingBookings")
                        .doc(requestId)
                        .update({
                            status: "confirmed",
                            paymentStatus: "paid",
                            paymentReference: reference,
                            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                        });
                }

                // 5. Build service object from first service (backward compatibility)
                const servicesList: any[] = Array.isArray(requestData.services) && requestData.services.length > 0
                    ? requestData.services
                    : (requestData.services ? [requestData.services] : []);
                const firstService = servicesList[0] || {};
                const serviceObject = {
                    serviceName: firstService.serviceName || "",
                    subcategoryName: firstService.subcategoryName || "",
                    subServiceName: firstService.subServiceName || "",
                    price: firstService.price || requestData.totalAmount || 0,
                    duration: firstService.duration || "",
                    serviceId: firstService.serviceId || "",
                    subcategoryId: firstService.subcategoryId || "",
                    subServiceId: firstService.subServiceId || "",
                };

                // Authoritative financial breakdown
                const servicesSubtotal = servicesList.reduce((acc: number, s: any) => acc + (Number(s?.price) || 0), 0) || Number(requestData.totalAmount) || 0;
                const distance = Number(requestData.acceptedByDistance) || 0;
                const transportFee = 1000 + Math.round(distance * 50);
                const subtotal = servicesSubtotal + transportFee;
                const vatAmount = Math.round(subtotal * 0.075);
                const grossTotal = subtotal + vatAmount;
                const platformCommission = Math.round(servicesSubtotal * 0.15) + vatAmount;
                const providerPayout = Math.round(servicesSubtotal * 0.85) + transportFee;

                // Generate the doorstep start code (stored separately in
                // orderSecrets, not on the order doc — see below).
                const startOtp = generateStartOtp();

                // 6. Parse dueDate
                const dueDateTime = parseServiceDateTime(requestData.preferredDate, requestData.preferredTime);

                // 7. Create the order document
                // The auto-generated orderId IS the trackOrderId.
                // On your client, after payment verifies, navigate to /orders/:orderId
                // and call onSnapshot(doc(db, 'orders', orderId), ...) for realtime tracking.
                const orderRef = firestore.collection("orders").doc();
                const orderId = orderRef.id;

                await orderRef.set({
                    bookingId: requestId,
                    trackOrderId: orderId,
                    orderType: "service",
                    orderStatus: "confirmed",
                    paymentStatus: "paid",
                    services: servicesList,
                    service: serviceObject,
                    pricing: {
                        servicesSubtotal,
                        transportFee,
                        vatAmount,
                        grossTotal,
                        platformCommissionRate: 0.15,
                        platformCommissionAmount: platformCommission,
                        providerServiceEarnings: Math.round(servicesSubtotal * 0.85),
                        providerTransportEarnings: transportFee,
                        providerTotalPayout: providerPayout,
                    },
                    startOtpVerified: false,
                    duration: firstService.duration || "",
                    totalAmount: grossTotal,
                    dueDate: dueDateTime ? admin.firestore.Timestamp.fromDate(dueDateTime) : null,
                    preferredDate: requestData.preferredDate || null,
                    preferredTime: requestData.preferredTime || null,
                    userId: requestData.userId,
                    userName: requestData.userName || "",
                    userPhone: requestData.userPhone || "",
                    userEmail: requestData.userEmail || "",
                    userProfileImage: requestData.userProfileImage || "",
                    providerId: requestData.acceptedBy || "",
                    providerName: requestData.acceptedByName || "",
                    providerPhone: requestData.acceptedByPhone || "",
                    providerEmail: requestData.acceptedByEmail || "",
                    providerProfileImage: requestData.acceptedByProfileImage || "",
                    providerRating: requestData.acceptedByRating || 0,
                    location: requestData.userAddress || "",
                    userLocation: requestData.userLocation || null,
                    paymentReference: reference,
                    additionalNotes: requestData.additionalNotes || "",
                    rating: null,
                    review: null,
                    statusHistory: {
                        confirmed: admin.firestore.FieldValue.serverTimestamp(),
                    },
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                // Doorstep code lives in its own collection, readable only by the
                // customer (see firestore.rules) — the order doc itself is readable
                // by the assigned provider too, so the code can't live there.
                await firestore.collection("orderSecrets").doc(orderId).set({
                    startOtp,
                    startOtpExpiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + START_OTP_TTL_MS),
                    startOtpAttempts: 0,
                    userId: requestData.userId,
                });

                logger.log(`✅ Order created: ${orderId} for request ${requestId}`);
                // Store orderId on payment doc so idempotency guard can find it on duplicate calls.
                await firestore.collection("payments").doc(reference).update({ orderId });

                // 8. Notify provider
                if (requestData.acceptedBy) {
                    const providerDoc = await firestore.collection("users").doc(requestData.acceptedBy).get();
                    const providerData = providerDoc.data();
                    if (providerData?.fcmToken) {
                        await sendPushNotification(
                            requestData.acceptedBy, providerData.fcmToken,
                            "💰 Payment Received!",
                            `${requestData.userName} has completed payment. Your order is confirmed!`,
                            { requestId, orderId, type: "payment_confirmed", click_action: "OPEN_ORDER_DETAILS" }
                        );
                    }
                }

                // 9. Delete cart items
                const cartIdsArray: string[] = Array.isArray(cartIds) ? cartIds : cartIds.split(",");
                await Promise.all(
                    cartIdsArray.map((id: string) =>
                        firestore.collection("cart").doc(id.trim()).delete()
                    )
                );

                return {
                    success: true,
                    message: "Payment verified successfully",
                    requestId,
                    orderId,          // ← use this to navigate: navigate(`/orders/${orderId}`)
                    trackOrderId: orderId,
                };
            } else {
                throw new Error("Payment verification failed");
            }
        } catch (error: any) {
            logger.error("❌ verifyPayment error:", error);
            throw new Error(error.message || "Failed to verify payment");
        }
    }
);


/**
 * Settles escrow payout to the provider's wallet when an order is approved.
 * Guaranteed idempotent via the `escrowSettled` flag on the order doc.
 */
async function settleOrderEscrow(
    orderId: string,
    orderData: any,
    reason: string = "service_completion"
): Promise<{ success: boolean; payoutAmount: number; alreadySettled?: boolean }> {
    if (!orderData || !orderData.providerId) {
        logger.warn(`⚠️ Cannot settle escrow for order ${orderId}: missing providerId`);
        return { success: false, payoutAmount: 0 };
    }

    if (orderData.escrowSettled) {
        logger.log(`ℹ️ Escrow for order ${orderId} already settled.`);
        return { success: true, payoutAmount: orderData.payoutAmount || 0, alreadySettled: true };
    }

    const providerId = orderData.providerId;
    const totalAmount = Number(orderData.totalAmount) || 0;

    // Use full itemized services list if available, or fall back to single serviceObject
    const servicesList: any[] = Array.isArray(orderData.services) && orderData.services.length > 0
        ? orderData.services
        : (orderData.service ? [orderData.service] : []);
    const servicesSubtotal = servicesList.reduce((acc: number, s: any) => acc + (Number(s?.price) || 0), 0);
    const pricing = orderData.pricing || {};
    const transportFee = Number(pricing.transportFee) || Number(orderData.transportFee) || 0;

    // Fair Payout: Provider receives 85% of services subtotal + 100% of transport fee
    let payoutAmount = Number(pricing.providerTotalPayout);
    if (isNaN(payoutAmount) || payoutAmount <= 0) {
        if (servicesSubtotal > 0) {
            payoutAmount = Math.round(servicesSubtotal * 0.85) + transportFee;
        } else {
            payoutAmount = Math.round(totalAmount * 0.95);
        }
    }
    const platformFee = Math.max(0, totalAmount - payoutAmount);

    const walletRef = firestore.collection("wallets").doc(providerId);
    const orderRef = firestore.collection("orders").doc(orderId);
    const txRef = walletRef.collection("transactions").doc();

    try {
        await firestore.runTransaction(async (t) => {
            const freshOrder = await t.get(orderRef);
            if (!freshOrder.exists) throw new Error("Order not found");
            if (freshOrder.data()?.escrowSettled) {
                logger.log(`ℹ️ Escrow for order ${orderId} already settled during transaction.`);
                return;
            }

            const walletSnap = await t.get(walletRef);
            const currentBalance = Number(walletSnap.data()?.balance) || 0;
            const currentEarnings = Number(walletSnap.data()?.totalEarnings) || 0;

            if (!walletSnap.exists) {
                t.set(walletRef, {
                    userId: providerId,
                    balance: payoutAmount,
                    currency: "NGN",
                    totalEarnings: payoutAmount,
                    totalSpending: 0,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            } else {
                t.update(walletRef, {
                    balance: currentBalance + payoutAmount,
                    totalEarnings: currentEarnings + payoutAmount,
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            }

            t.set(txRef, {
                id: txRef.id,
                orderId,
                type: "service_payout",
                title: `Payout for ${orderData.service?.subServiceName || orderData.service?.serviceName || "Service"}`,
                amount: payoutAmount,
                grossAmount: totalAmount,
                platformFee,
                currency: "NGN",
                status: "completed",
                reason,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            t.update(orderRef, {
                escrowSettled: true,
                escrowSettledAt: admin.firestore.FieldValue.serverTimestamp(),
                payoutAmount,
                platformFee,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
        });

        logger.log(`💰 Escrow settled for order ${orderId}: ₦${payoutAmount} credited to provider ${providerId}`);
        return { success: true, payoutAmount };
    } catch (err: any) {
        logger.error(`❌ settleOrderEscrow failed for order ${orderId}:`, err);
        return { success: false, payoutAmount: 0 };
    }
}

// The only writer of orders.orderStatus. Orders are backend-write-only (see
// firestore.rules), so every gate below is the single enforced path — the
// provider and client apps must call this callable, they cannot write orders.
//
// State machine (see spec 0003 shared contract):
//   confirmed → provider_en_route → service_started → completed → approved
//                                                      completed → disputed
// Ownership: provider drives en_route/started/completed; client drives
// approved/disputed, and only from completed.
export const updateOrderStatus = onCall(
    { region: "us-central1" },
    async (request) => {
        try {
            if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

            const callerId = request.auth.uid;
            const { orderId, newStatus, disputeReason } = request.data;

            if (!orderId || !newStatus) throw new HttpsError("invalid-argument", "orderId and newStatus are required");

            const PROVIDER_STATUSES = ["provider_en_route", "service_started", "completed"];
            const CLIENT_STATUSES = ["approved", "disputed"];
            const ALL_VALID = [...PROVIDER_STATUSES, ...CLIENT_STATUSES];

            if (!ALL_VALID.includes(newStatus)) {
                throw new HttpsError("invalid-argument", `Invalid status: ${newStatus}. Valid: ${ALL_VALID.join(", ")}`);
            }

            const orderDoc = await firestore.collection("orders").doc(orderId).get();
            if (!orderDoc.exists) throw new HttpsError("not-found", "Order not found");

            const orderData = orderDoc.data()!;
            const currentStatus = orderData.orderStatus;

            // Authorization by acting party.
            if (PROVIDER_STATUSES.includes(newStatus) && orderData.providerId !== callerId) {
                throw new HttpsError("permission-denied", "Unauthorized: only the assigned provider can update this order");
            }
            if (CLIENT_STATUSES.includes(newStatus) && orderData.userId !== callerId) {
                throw new HttpsError("permission-denied", "Unauthorized: only the client can approve or dispute the order");
            }

            // Status may only advance along the state machine; reject any other jump.
            const VALID_TRANSITIONS: Record<string, string[]> = {
                confirmed: ["provider_en_route"],
                provider_en_route: ["service_started"],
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

            // Due-time gate on service_started: a provider may not mark a job started
            // before its scheduled dueDate (minus a fixed grace). Fails open with a
            // warning when dueDate is null (a parse failure upstream) rather than
            // blocking a real job over a missing timestamp.
            let startOtpWasVerified = false;
            if (newStatus === "service_started") {
                const dueMs = orderData.dueDate?.toMillis?.();
                if (typeof dueMs !== "number") {
                    logger.warn(`⚠️ Order ${orderId} has no dueDate; allowing service_started (gate fails open).`);
                } else if (Date.now() < dueMs - SERVICE_START_GRACE_MS) {
                    throw new HttpsError("failed-precondition", "Too early: this service cannot be started before its scheduled time.");
                }

                // Physical presence gate (Security): verify the Doorstep Start-OTP.
                // Stored separately in orderSecrets (never on the order doc) so the
                // assigned provider — who can read the order doc — cannot read the
                // code meant to gate their own claim of being on-site. Also rate
                // limited and expiring, unlike the original implementation.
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
                        await secretRef.update({ startOtpAttempts: admin.firestore.FieldValue.increment(1) });
                        throw new HttpsError("invalid-argument", "Invalid Start Code: Please ask the customer for the 6-digit start code displayed on their screen.");
                    }

                    // Verified — delete it so it can't be reused or guessed further.
                    await secretRef.delete();
                    startOtpWasVerified = true;
                }
            }

            // Build the update. Dispute carries a reason and stamps disputedAt so the
            // auto-approve scheduler leaves it alone.
            const updatePayload: Record<string, any> = {
                orderStatus: newStatus,
                [`statusHistory.${newStatus}`]: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            };
            if (newStatus === "service_started" && startOtpWasVerified) {
                updatePayload.startOtpVerified = true;
                updatePayload.startOtpVerifiedAt = admin.firestore.FieldValue.serverTimestamp();
            }
            if (newStatus === "disputed") {
                updatePayload.disputeReason = (typeof disputeReason === "string" && disputeReason.trim())
                    ? disputeReason.trim()
                    : "No reason provided";
                updatePayload.disputedAt = admin.firestore.FieldValue.serverTimestamp();
            }

            await firestore.collection("orders").doc(orderId).update(updatePayload);

            // If order was approved, settle escrow funds into the provider's wallet
            if (newStatus === "approved") {
                await settleOrderEscrow(orderId, orderData, "user_approved");
            }

            // Notify the party who needs to know (see the notification matrix in 0003a).
            const statusMessages: Record<string, { title: string; body: string }> = {
                provider_en_route: {
                    title: "🚗 Provider On The Way!",
                    body: `${orderData.providerName} is heading to your location.`,
                },
                service_started: {
                    title: "🔨 Service Started",
                    body: `${orderData.providerName} has started your ${orderData.service?.subServiceName || "service"}.`,
                },
                completed: {
                    title: "✅ Service Completed",
                    body: `${orderData.providerName} has marked the service complete. Please approve when satisfied.`,
                },
                approved: {
                    title: "🎉 Order Approved!",
                    body: `${orderData.userName} approved the service. Great work!`,
                },
                disputed: {
                    title: "⚠️ Problem Reported",
                    body: `${orderData.userName} reported a problem with the service. Please review.`,
                },
            };

            // Provider statuses notify the client; approved/disputed notify the provider.
            const notifyUserId = PROVIDER_STATUSES.includes(newStatus)
                ? orderData.userId
                : orderData.providerId;

            const notifyUserDoc = await firestore.collection("users").doc(notifyUserId).get();
            const notifyUserData = notifyUserDoc.data();

            if (notifyUserData?.fcmToken && statusMessages[newStatus]) {
                await sendPushNotification(
                    notifyUserId,
                    notifyUserData.fcmToken,
                    statusMessages[newStatus].title,
                    statusMessages[newStatus].body,
                    { orderId, type: "order_status_update", newStatus, click_action: "OPEN_ORDER_DETAILS" }
                );
            }

            // A dispute also alerts the admin, so it never sits unseen.
            if (newStatus === "disputed") {
                const adminDoc = await firestore.collection("users").doc(ADMIN_UID).get();
                const adminToken = adminDoc.data()?.fcmToken;
                if (adminToken) {
                    await sendPushNotification(
                        ADMIN_UID,
                        adminToken,
                        "⚠️ Order Disputed",
                        `Order ${orderId} was disputed by ${orderData.userName}.`,
                        { orderId, type: "order_disputed", click_action: "OPEN_ORDER_DETAILS" }
                    );
                } else {
                    logger.warn(`⚠️ Dispute on order ${orderId}: admin has no fcmToken, alert skipped.`);
                }
            }

            logger.log(`✅ Order ${orderId} → ${newStatus} by ${callerId}`);

            return { success: true, orderId, newStatus };
        } catch (error: any) {
            logger.error("❌ updateOrderStatus error:", error);
            if (error instanceof HttpsError) {
                throw error;
            }
            throw new HttpsError("internal", error.message || "Failed to update order status");
        }
    }
);


// Auto-approve safety net: a completed order the user never acts on must not hang
// the provider's payout forever. Approves orders that sat in `completed` past
// AUTO_APPROVE_AFTER_MS with no user action, setting autoApproved: true. Each order
// is re-read inside a transaction and only written if it is STILL completed, so a
// dispute that lands after the query cannot be stomped back to approved.
export const autoApproveCompletedOrders = onSchedule(
    { schedule: TIMING.SCHEDULER_AUTO_APPROVE, region: "us-central1", timeZone: "Africa/Lagos" },
    async () => {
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
                        orderStatus: "approved",
                        autoApproved: true,
                        "statusHistory.approved": admin.firestore.FieldValue.serverTimestamp(),
                        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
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
                { uid: data.userId, body: "Your order was automatically approved after the review window." },
                { uid: data.providerId, body: `${data.userName || "The customer"}'s order auto-approved. Payment will be released.` },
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
                        { orderId: docSnap.id, type: "order_auto_approved", click_action: "OPEN_ORDER_DETAILS" }
                    );
                }
            }
        }
    }
);

// =============================================================================
// FUNCTION: Resolve Order Dispute (Admin Callable)
// =============================================================================
export const resolveOrderDispute = onCall(
    { region: "us-central1" },
    async (request) => {
        try {
            if (!request.auth) throw new Error("Authentication required");
            const callerId = request.auth.uid;
            const isAdmin = callerId === ADMIN_UID || request.auth.token?.admin === true;
            if (!isAdmin) {
                const adminSnap = await firestore.collection("admins").doc(callerId).get();
                if (!adminSnap.exists) {
                    throw new Error("Unauthorized: Admin privileges required");
                }
            }

            const { orderId, resolution, adminNotes } = request.data;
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
                    orderStatus: "approved",
                    disputeResolution: resolutionData,
                    "statusHistory.approved": timestamp,
                    updatedAt: timestamp,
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
                            { orderId, type: "dispute_resolved", click_action: "OPEN_ORDER_DETAILS" }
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
                            { orderId, type: "dispute_resolved", click_action: "OPEN_ORDER_DETAILS" }
                        );
                    }
                }
                // Refund customer -> Execute real wallet refund into customer's wallet
                const refundAmount = Number(orderData.totalAmount) || 0;
                const customerWalletRef = firestore.collection("wallets").doc(orderData.userId);
                const txRef = customerWalletRef.collection("transactions").doc();

                await firestore.runTransaction(async (tx) => {
                    const freshOrder = await tx.get(orderRef);
                    if (!freshOrder.exists) throw new Error("Order not found");
                    if (freshOrder.data()?.orderStatus !== "disputed") {
                        throw new Error("Order is no longer in disputed status");
                    }

                    const walletSnap = await tx.get(customerWalletRef);
                    const currentBalance = Number(walletSnap.data()?.balance) || 0;
                    const newBalance = currentBalance + refundAmount;

                    if (!walletSnap.exists) {
                        tx.set(customerWalletRef, {
                            userId: orderData.userId,
                            balance: refundAmount,
                            currency: "NGN",
                            totalEarnings: 0,
                            totalSpending: 0,
                            createdAt: timestamp,
                            updatedAt: timestamp,
                        });
                    } else {
                        tx.update(customerWalletRef, {
                            balance: newBalance,
                            updatedAt: timestamp,
                        });
                    }

                    tx.set(txRef, {
                        id: txRef.id,
                        userId: orderData.userId,
                        orderId,
                        type: "dispute_refund",
                        direction: "credit",
                        amount: refundAmount,
                        balanceBefore: currentBalance,
                        balanceAfter: newBalance,
                        currency: "NGN",
                        status: "completed",
                        title: `Dispute Refund: ${orderData.service?.subServiceName || orderData.service?.serviceName || "Service"}`,
                        description: `Admin resolved dispute in your favor: ${adminNotes?.trim() || "Order refunded"}`,
                        reference: `ref_${orderId}`,
                        createdAt: timestamp,
                    });

                    tx.update(orderRef, {
                        orderStatus: "refunded",
                        escrowRefunded: true,
                        escrowRefundedAt: timestamp,
                        refundAmount,
                        refundMethod: "wallet_credit",
                        disputeResolution: resolutionData,
                        "statusHistory.refunded": timestamp,
                        updatedAt: timestamp,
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
                            { orderId, type: "dispute_resolved", click_action: "OPEN_ORDER_DETAILS" }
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
                            { orderId, type: "dispute_resolved", click_action: "OPEN_ORDER_DETAILS" }
                        );
                    }
                }
            }

            logger.log(`✅ Dispute resolved for order ${orderId} by ${callerId}: ${resolution}`);
            return { success: true, orderId, resolution };
        } catch (error: any) {
            logger.error("❌ resolveOrderDispute error:", error);
            throw new Error(error.message || "Failed to resolve order dispute");
        }
    }
);




// After a service is approved, the client rates the provider and the service.
// The only writer of reviews and of the rating aggregates on users/services-catalog,
// so those stay backend-write-only. One review per order (doc id = orderId), and the
// order stamp plus both aggregate increments run in one transaction that re-reads the
// order and aborts if it is already rated, so a double tap cannot double count.
export const submitReview = onCall(
    { region: "us-central1" },
    async (request) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");
            const callerId = request.auth.uid;

            const { orderId, providerRating, serviceRating, comment } = request.data;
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
                }, { merge: true });

                tx.set(catalogRef, {
                    serviceRatingSum: svcSum,
                    serviceRatingCount: svcCount,
                    rating: svcSum / svcCount,
                }, { merge: true });
            });

            // Notify the provider they received a rating.
            const providerDoc = await firestore.collection("users").doc(providerId).get();
            const providerToken = providerDoc.data()?.fcmToken;
            if (providerToken) {
                await sendPushNotification(
                    providerId, providerToken,
                    "⭐ New Review",
                    `${userName} rated your service ${providerRating}/5.`,
                    { orderId, type: "review_received", click_action: "OPEN_ORDER_DETAILS" }
                );
            }

            logger.log(`✅ Review submitted for order ${orderId} by ${callerId}`);
            return { success: true, reviewId: orderId };
        } catch (error: any) {
            logger.error("❌ submitReview error:", error);
            throw new Error(error.message || "Failed to submit review");
        }
    }
);


export const initializeConsultationPayment = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"] },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");

            const userId = request.auth.uid;
            const { requestId, email, metadata, origin } = request.data;

            if (!requestId || !email) {
                throw new Error("Missing required fields: requestId, email");
            }

            // Load the accepted request; the price comes from it, never from the
            // client (AC-2). Verify ownership and that an expert has accepted.
            const requestDoc = await firestore.collection("consultationRequests").doc(requestId).get();
            if (!requestDoc.exists) throw new Error("Consultation request not found");
            const requestData = requestDoc.data()!;

            if (requestData.userId !== userId) {
                throw new Error("Unauthorized: this consultation request is not yours");
            }
            if (requestData.status !== "accepted" || !requestData.acceptedBy) {
                throw new Error("This request has not been accepted by an expert yet");
            }

            const quotedAmount = requestData.quotedAmount;
            if (typeof quotedAmount !== "number" || quotedAmount <= 0) {
                throw new Error("This request has no valid quote; cannot take payment");
            }

            // Curfew: physical consultations must start by 10 PM (online is unrestricted).
            // Throws before any Paystack init, so no payment is created for an invalid booking.
            // The booking page's finalized session type wins; falls back to the dialog preference.
            const sessionType = metadata?.sessionType || requestData.preferences?.sessionType || "physical";
            if (sessionType === "physical") {
                const violation = curfewViolation(
                    metadata?.preferredDate || "",
                    metadata?.preferredTime || "",
                    "start-by",
                );
                if (violation) throw new Error(violation);
            }

            const expertId = requestData.acceptedBy;
            const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";
            const reference = `consultation_${requestId}_${userId}_${Date.now()}`;

            const response = await axios.post(
                "https://api.paystack.co/transaction/initialize",
                {
                    email,
                    amount: quotedAmount * 100, // kobo, from the stored quote only
                    currency: "NGN",
                    reference,
                    callback_url: resolveCallbackUrl(origin),
                    metadata: {
                        userId,
                        requestId,
                        expertId,
                        paymentType: "consultation",
                        custom_fields: [
                            {
                                display_name: "Consultation Request",
                                variable_name: "request_id",
                                value: requestId,
                            },
                        ],
                        ...metadata,
                    },
                    channels: ["card", "bank", "ussd", "qr", "mobile_money", "bank_transfer"],
                },
                {
                    headers: {
                        Authorization: `Bearer ${paystackSecretKey}`,
                        "Content-Type": "application/json",
                    },
                }
            );

            if (response.data.status) {
                // Persist payment record for verification later
                await firestore.collection("payments").doc(reference).set({
                    userId,
                    requestId,
                    expertId,
                    amount: quotedAmount,
                    reference,
                    access_code: response.data.data.access_code,
                    status: "pending",
                    paymentType: "consultation",
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                return {
                    success: true,
                    authorization_url: response.data.data.authorization_url,
                    access_code: response.data.data.access_code,
                    reference,
                };
            } else {
                throw new Error("Failed to initialize consultation payment with Paystack");
            }
        } catch (error: any) {
            logger.error("❌ initializeConsultationPayment error:", error);
            throw new Error(error.message || "Failed to initialize consultation payment");
        }
    }
);


export const verifyConsultationPayment = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"] },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");

            const userId = request.auth.uid;
            const { reference } = request.data;
            if (!reference) throw new Error("Payment reference is required");

            const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";

            // 1. Verify with Paystack
            const response = await axios.get(
                `https://api.paystack.co/transaction/verify/${reference}`,
                { headers: { Authorization: `Bearer ${paystackSecretKey}` } }
            );

            if (!response.data.status || response.data.data.status !== "success") {
                throw new Error("Payment verification failed — transaction not successful");
            }

            // 2. Load local payment record
            const paymentDoc = await firestore
                .collection("payments")
                .doc(reference)
                .get();

            if (!paymentDoc.exists) throw new Error("Consultation payment record not found");

            const paymentData = paymentDoc.data()!;
            const { requestId, expertId } = paymentData;

            // 3a. Reference-level idempotency: this exact payment already booked.
            if (paymentData.status === "success" && paymentData.bookingId) {
                logger.log(`⚠️ Consultation payment ${reference} already verified — returning existing booking`);
                return {
                    success: true,
                    message: "Payment already verified",
                    bookingId: paymentData.bookingId,
                };
            }

            // 3b. Request-level idempotency: the request is already confirmed (e.g.
            // a second init from another tab). Return the existing booking; never
            // create a second order for the same request.
            const requestRef = firestore.collection("consultationRequests").doc(requestId);
            const preSnap = await requestRef.get();
            if (!preSnap.exists) throw new Error("Consultation request not found");
            const preData = preSnap.data()!;
            if (preData.status === "confirmed" && preData.bookingId) {
                await firestore.collection("payments").doc(reference).update({
                    status: "success",
                    bookingId: preData.bookingId,
                    verifiedAt: admin.firestore.FieldValue.serverTimestamp(),
                    paystackResponse: response.data.data,
                });
                logger.log(`⚠️ Request ${requestId} already confirmed — returning existing booking`);
                return {
                    success: true,
                    message: "Consultation already booked",
                    bookingId: preData.bookingId,
                };
            }

            // 4. Mark payment as successful
            await firestore.collection("payments").doc(reference).update({
                status: "success",
                verifiedAt: admin.firestore.FieldValue.serverTimestamp(),
                paystackResponse: response.data.data,
            });

            // 5. Fetch expert (for display) — no consultations[] lookup any more.
            const expertDoc = await firestore.collection("field-experts").doc(expertId).get();
            const expertData = expertDoc.data() || {};

            // 6. Fetch user profile + read booking metadata from the request/payment.
            const meta = response.data.data.metadata || {};
            const userDoc = await firestore.collection("users").doc(userId).get();
            const userData = userDoc.data() || {};

            const hours: number = preData.preferences?.hours || 0;
            const ratePerHour: number = preData.ratePerHour || 0;
            const subtotal: number = preData.quotedSubtotal || 0;
            const vat: number = preData.quotedVat || 0;
            const totalAmount: number = preData.quotedAmount || paymentData.amount || 0;
            // Booking-page choice wins; falls back to the dialog preference.
            const sessionType: "online" | "physical" =
                (meta.sessionType || preData.preferences?.sessionType) === "online" ? "online" : "physical";
            const preferredDate = meta.preferredDate || "";
            const preferredTime = meta.preferredTime || "";

            // sessionEndsAt = preferred start (WAT) + booked hours. Drives the
            // time-based review unlock (AC-10).
            const startInstant = toWatInstant(preferredDate, preferredTime);
            const sessionEndsAt = startInstant
                ? admin.firestore.Timestamp.fromMillis(startInstant.getTime() + hours * 60 * 60 * 1000)
                : null;

            const clientName = userData.firstName
                ? `${userData.firstName} ${userData.lastName || ""}`.trim()
                : meta.userName || preData.userName || "";
            const expertName = expertData.userName || preData.acceptedByName || "Your expert";

            const bookingRef = firestore.collection("orders").doc();
            const bookingId = bookingRef.id;

            // 7. Create the consultation order the user tracks under Orders.
            await bookingRef.set({
                bookingId: requestId,
                requestId,
                trackOrderId: bookingId,
                orderType: "consultation",
                orderStatus: "upcoming",
                paymentStatus: "paid",

                // Display fields the Orders → Consultations table reads.
                consultationName: preData.expertiseType || "Consultation",
                mode: sessionType,
                duration: `${hours} ${hours === 1 ? "hour" : "hours"}`,
                date: preferredDate,
                time: preferredTime,

                // Money (from the request quote snapshot; nothing re-rounds).
                hours,
                ratePerHour,
                subtotal,
                vat,
                totalAmount,
                amount: totalAmount,

                sessionType,
                sessionEndsAt,
                preferredDate,
                preferredTime,
                address: meta.address || "",
                userLocation: meta.userLocation || userData.location || null,
                contactNumber: meta.contactNumber || userData.phoneNumber || "",

                userId,
                userName: clientName,
                userEmail: userData.email || meta.email || "",
                userPhone: userData.phoneNumber || meta.contactNumber || "",
                userProfileImage: userData.profileImage || "",

                expertId,
                expertName,
                expertPhone: expertData.phoneNumber || "",
                expertProfileImage: expertData.profileImage || "",
                expertBio: expertData.bio || "",
                expertiseType: preData.expertiseType || "",

                // Mirror the expert as the "provider" so the expert/provider app —
                // which reads the orders collection keyed on providerId, exactly like
                // a service order — can see the booked consultation. The spec-0004
                // refactor switched to expertId-only, which is what hid consultations
                // from the provider side. Keep both id fields for compatibility.
                providerId: expertId,
                providerName: expertName,
                providerPhone: expertData.phoneNumber || "",
                providerProfileImage: expertData.profileImage || "",
                providerBio: expertData.bio || "",
                providerRating: expertData.rating || 0,
                // Some provider-side order lists filter on `status` rather than
                // `orderStatus`; mirror it so neither shape misses the booking.
                status: "upcoming",

                paymentReference: reference,
                rating: null,
                review: null,
                ratedAt: null,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // 8. Confirm the request and stamp the bookingId (request-level guard).
            await requestRef.update({
                status: "confirmed",
                paymentStatus: "paid",
                bookingId,
                paymentReference: reference,
                paymentCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // 9. Feed the expert's dashboard queue (kept for the expert app).
            await firestore.collection("field-experts").doc(expertId).update({
                upcomingConsultations: admin.firestore.FieldValue.arrayUnion({
                    bookingId,
                    requestId,
                    userId,
                    userName: clientName,
                    expertiseType: preData.expertiseType || "",
                    hours,
                    sessionType,
                    totalAmount,
                    preferredDate,
                    preferredTime,
                    address: meta.address || "",
                    contactNumber: meta.contactNumber || "",
                    paymentReference: reference,
                    status: "upcoming",
                    createdAt: new Date().toISOString(),
                }),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // 10. Store bookingId on payment doc for reference-level idempotency.
            await firestore.collection("payments").doc(reference).update({ bookingId });

            // 11. Send FCM push to the expert.
            const expertUserDoc = await firestore.collection("users").doc(expertId).get();
            const expertUserData = expertUserDoc.data();

            if (expertUserData?.fcmToken) {
                await sendPushNotification(
                    expertId,
                    expertUserData.fcmToken,
                    "📅 New Consultation Booked!",
                    `${clientName || "A client"} booked a ${hours}-hour ${sessionType} consultation with you.`,
                    {
                        bookingId,
                        requestId,
                        userId,
                        type: "consultation_booked",
                        click_action: "OPEN_CONSULTATION_DETAILS",
                    },
                    "booking_updates"
                );
            }

            logger.log(`✅ Consultation booking created: ${bookingId} for expert ${expertId}`);

            return {
                success: true,
                message: "Consultation payment verified successfully",
                bookingId,
            };
        } catch (error: any) {
            logger.error("❌ verifyConsultationPayment error:", error);
            throw new Error(error.message || "Failed to verify consultation payment");
        }
    }
);

// ============================================================================
// COURSES SYSTEM: PAYMENTS, EXAMS & CERTIFICATION
// ============================================================================

export const initializeCoursePayment = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"] },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");
            const userId = request.auth.uid;
            const { courseId, email, origin } = request.data;
            if (!courseId || !email) {
                throw new Error("Missing required fields: courseId, email");
            }

            // Fetch course
            const courseDoc = await firestore.collection("courses").doc(courseId).get();
            let courseData: any = null;
            if (courseDoc.exists) {
                courseData = { id: courseDoc.id, ...courseDoc.data() };
            } else {
                // Check in field-experts courses array as fallback
                const expertsSnap = await firestore.collection("field-experts").get();
                for (const expDoc of expertsSnap.docs) {
                    const data = expDoc.data();
                    const found = (data.courses || []).find((c: any) => c.id === courseId);
                    if (found) {
                        courseData = { ...found, providerId: expDoc.id };
                        break;
                    }
                }
            }

            if (!courseData) throw new Error("Course not found");

            const price = Number(courseData.price);
            if (!price || price <= 0) {
                throw new Error("Invalid course price");
            }

            const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";
            const reference = `course_${courseId}_${userId}_${Date.now()}`;

            const response = await axios.post(
                "https://api.paystack.co/transaction/initialize",
                {
                    email,
                    amount: price * 100, // in kobo
                    currency: "NGN",
                    reference,
                    callback_url: resolveCallbackUrl(origin),
                    metadata: {
                        userId,
                        courseId,
                        providerId: courseData.providerId,
                        courseTitle: courseData.title,
                        paymentType: "course",
                        custom_fields: [
                            {
                                display_name: "Course Title",
                                variable_name: "course_title",
                                value: courseData.title,
                            },
                        ],
                    },
                    channels: ["card", "bank", "ussd", "qr", "mobile_money", "bank_transfer"],
                },
                {
                    headers: {
                        Authorization: `Bearer ${paystackSecretKey}`,
                        "Content-Type": "application/json",
                    },
                }
            );

            if (response.data.status) {
                await firestore.collection("payments").doc(reference).set({
                    userId,
                    courseId,
                    providerId: courseData.providerId || "",
                    amount: price,
                    reference,
                    access_code: response.data.data.access_code,
                    status: "pending",
                    paymentType: "course",
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                return {
                    success: true,
                    authorization_url: response.data.data.authorization_url,
                    access_code: response.data.data.access_code,
                    reference,
                };
            } else {
                throw new Error("Failed to initialize course payment with Paystack");
            }
        } catch (error: any) {
            logger.error("❌ initializeCoursePayment error:", error);
            throw new Error(error.message || "Failed to initialize course payment");
        }
    }
);

export const verifyCoursePayment = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"] },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");
            const userId = request.auth.uid;
            const { reference } = request.data;
            if (!reference) throw new Error("Payment reference is required");

            const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";

            // 1. Verify with Paystack
            const response = await axios.get(
                `https://api.paystack.co/transaction/verify/${reference}`,
                { headers: { Authorization: `Bearer ${paystackSecretKey}` } }
            );

            if (!response.data.status || response.data.data.status !== "success") {
                throw new Error("Payment verification failed - transaction not successful");
            }

            // 2. Load payment record
            const paymentDoc = await firestore.collection("payments").doc(reference).get();
            if (!paymentDoc.exists) throw new Error("Course payment record not found");
            const paymentData = paymentDoc.data()!;
            const { courseId, providerId, amount } = paymentData;

            // Idempotency: check if enrollment already active
            const enrollmentId = `${userId}_${courseId}`;
            const enrollmentRef = firestore.collection("courseEnrollments").doc(enrollmentId);
            const enrollmentSnap = await enrollmentRef.get();
            if (enrollmentSnap.exists && enrollmentSnap.data()?.paymentStatus === "paid") {
                logger.log(`⚠️ Course payment ${reference} already enrolled - returning success`);
                return {
                    success: true,
                    message: "Course already enrolled",
                    enrollmentId,
                    courseId,
                };
            }

            // Fetch course & user
            const courseDoc = await firestore.collection("courses").doc(courseId).get();
            let courseTitle = paymentData.courseTitle || "Course";
            let actualProviderId = providerId;
            if (courseDoc.exists) {
                const cData = courseDoc.data()!;
                courseTitle = cData.title || courseTitle;
                actualProviderId = cData.providerId || actualProviderId;
                // Increment enrolledCount
                await firestore.collection("courses").doc(courseId).update({
                    enrolledCount: admin.firestore.FieldValue.increment(1),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                }).catch(() => {});
            }

            const userDoc = await firestore.collection("users").doc(userId).get();
            const userData = userDoc.data() || {};
            const studentName = userData.firstName
                ? `${userData.firstName} ${userData.lastName || ""}`.trim()
                : userData.userName || "Learner";

            // 3. Mark payment success
            await firestore.collection("payments").doc(reference).update({
                status: "success",
                enrollmentId,
                verifiedAt: admin.firestore.FieldValue.serverTimestamp(),
                paystackResponse: response.data.data,
            });

            // 4. Create/update course enrollment
            await enrollmentRef.set({
                id: enrollmentId,
                userId,
                userName: studentName,
                userEmail: userData.email || "",
                courseId,
                courseTitle,
                providerId: actualProviderId || "",
                paymentStatus: "paid",
                paymentReference: reference,
                amountPaid: amount,
                enrolledAt: admin.firestore.FieldValue.serverTimestamp(),
                progress: {
                    completedLessonIds: [],
                    currentModuleId: "",
                    currentLessonId: "",
                    lastPlaybackPositionSeconds: 0,
                    inVideoAnswers: {},
                    completionPercentage: 0,
                    isCourseCompleted: false,
                },
                examSchedule: {
                    status: "not_scheduled",
                },
                examAttempts: [],
                passed: false,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            }, { merge: true });

            // 5. Create Order entry for orders tab
            const bookingRef = firestore.collection("orders").doc();
            await bookingRef.set({
                bookingId: enrollmentId,
                trackOrderId: bookingRef.id,
                orderType: "course",
                orderStatus: "confirmed",
                paymentStatus: "paid",
                courseName: courseTitle,
                totalAmount: amount,
                userId,
                userName: studentName,
                userEmail: userData.email || "",
                providerId: actualProviderId || "",
                paymentReference: reference,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            logger.log(`✅ Course enrollment created: ${enrollmentId} for user ${userId}`);

            return {
                success: true,
                message: "Course enrolled successfully",
                enrollmentId,
                courseId,
            };
        } catch (error: any) {
            logger.error("❌ verifyCoursePayment error:", error);
            throw new Error(error.message || "Failed to verify course payment");
        }
    }
);

export const submitCourseExam = onCall(
    { region: "us-central1" },
    async (request: any) => {
        try {
            if (!request.auth) {
                throw new HttpsError("unauthenticated", "User must be authenticated to submit exam");
            }
            const userId = request.auth.uid;
            const { courseId, answers } = request.data || {}; // answers: Record<string, number | string>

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

            let totalPoints = 0;
            let earnedPoints = 0;
            let hasSubjectiveQuestions = false;

            questions.forEach((q: any) => {
                const pts = q.points || 1;
                totalPoints += pts;
                if (q.type === "multiple_choice" || q.type === "single_choice" || !q.type) {
                    const studentAns = answers[q.id];
                    if (studentAns !== undefined && Number(studentAns) === Number(q.correctOptionIndex)) {
                        earnedPoints += pts;
                    }
                } else if (q.type === "open_ended") {
                    hasSubjectiveQuestions = true;
                }
            });

            const passingThreshold = examConfig.passingScorePercentage || 70;
            const objectiveScorePercentage = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
            const passed = !hasSubjectiveQuestions && objectiveScorePercentage >= passingThreshold;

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

            const attempts = enrollmentData.examAttempts || [];
            const maxAttempts = examConfig.maxAttempts || 3;
            if (attempts.length >= maxAttempts) {
                throw new HttpsError("failed-precondition", `You have reached the maximum allowed attempts (${maxAttempts}) for this exam.`);
            }

            const attemptNumber = attempts.length + 1;

            let certificateId = enrollmentData.certificateId || null;

            // If passed and no prior certificate, mint certificate
            if (passed && !certificateId) {
                const certRandom = Math.floor(1000 + Math.random() * 9000);
                certificateId = `EB-CERT-${new Date().getFullYear()}-${certRandom}`;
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
            } else if (certificateId && objectiveScorePercentage > (enrollmentData.finalGradePercentage || 0)) {
                // If student retook and achieved a higher score, update their verified certificate
                try {
                    await firestore.collection("certificates").doc(certificateId).update({
                        finalGrade: objectiveScorePercentage,
                        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                    });
                } catch (certErr) {
                    logger.error("Failed to update certificate grade:", certErr);
                }
            }

            // Important: FieldValue.serverTimestamp() cannot be used inside an array in Firestore
            const now = new Date();
            const newAttempt = {
                attemptNumber,
                startedAt: now,
                submittedAt: now,
                answers,
                objectiveScore: objectiveScorePercentage,
                totalScorePercentage: objectiveScorePercentage,
                passed,
                gradedBy: hasSubjectiveQuestions ? "pending_instructor" : "auto",
                status: hasSubjectiveQuestions ? "needs_review" : "graded",
                gradedAt: now,
            };

            const bestScore = Math.max(objectiveScorePercentage, Number(enrollmentData.finalGradePercentage) || 0);
            const overallPassed = Boolean(enrollmentData.passed || passed);

            const updatePayload: Record<string, any> = {
                "examSchedule.status": hasSubjectiveQuestions ? "submitted" : "graded",
                examAttempts: admin.firestore.FieldValue.arrayUnion(newAttempt),
                finalGradePercentage: bestScore,
                passed: overallPassed,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            };

            if (certificateId) {
                updatePayload.certificateId = certificateId;
            }
            if (overallPassed && !enrollmentData.certificateIssuedAt) {
                updatePayload.certificateIssuedAt = admin.firestore.FieldValue.serverTimestamp();
            }

            await enrollmentRef.update(updatePayload);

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

export const gradeStudentCourseExam = onCall(
    { region: "us-central1" },
    async (request: any) => {
        try {
            if (!request.auth) {
                throw new HttpsError("unauthenticated", "User must be authenticated");
            }
            const providerId = request.auth.uid;
            const { enrollmentId, finalScorePercentage, feedback } = request.data || {};

            if (!enrollmentId || finalScorePercentage === undefined) {
                throw new HttpsError("invalid-argument", "Missing enrollmentId or finalScorePercentage");
            }

            const enrollmentRef = firestore.collection("courseEnrollments").doc(enrollmentId);
            const enrollmentSnap = await enrollmentRef.get();
            if (!enrollmentSnap.exists) {
                throw new HttpsError("not-found", "Enrollment not found");
            }

            const enrollmentData = enrollmentSnap.data()!;
            if (enrollmentData.providerId !== providerId) {
                const userSnap = await firestore.collection("users").doc(providerId).get();
                if (userSnap.data()?.role !== "admin") {
                    throw new HttpsError("permission-denied", "Unauthorized to grade this exam");
                }
            }

            const courseDoc = await firestore.collection("courses").doc(enrollmentData.courseId).get();
            const courseData = courseDoc.data() || {};
            const passingScore = courseData.examConfig?.passingScorePercentage || 70;
            const passed = finalScorePercentage >= passingScore;

            let certificateId = enrollmentData.certificateId;
            if (passed && !certificateId) {
                const certRandom = Math.floor(1000 + Math.random() * 9000);
                certificateId = `EB-CERT-${new Date().getFullYear()}-${certRandom}`;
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
                    finalGrade: finalScorePercentage,
                    enrollmentId,
                    verificationUrl: `/verify-certificate/${certificateId}`,
                    isValid: true,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            }

            const updatePayload: Record<string, any> = {
                "examSchedule.status": "graded",
                finalGradePercentage: finalScorePercentage,
                passed,
                instructorFeedback: feedback || "",
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            };
            if (certificateId) {
                updatePayload.certificateId = certificateId;
            }
            if (passed) {
                updatePayload.certificateIssuedAt = admin.firestore.FieldValue.serverTimestamp();
            }

            await enrollmentRef.update(updatePayload);

            return {
                success: true,
                message: "Exam graded successfully",
                finalScorePercentage,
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

async function sendPushNotificationFieldExpert(
    firestore: admin.firestore.Firestore,
    userId: string,
    fcmToken: string,
    title: string,
    body: string,
    data: Record<string, string>,
    channelId = "booking_updates"
): Promise<void> {
    try {
        await admin.messaging().send({
            notification: { title, body },
            data,
            token: fcmToken,
            android: {
                priority: "high",
                notification: { sound: "default", priority: "high", channelId },
            },
            apns: {
                payload: { aps: { sound: "default", badge: 1, contentAvailable: true } },
                headers: { "apns-priority": "10" },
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
    { document: "consultationRequests/{requestId}", region: "us-central1" },
    async (event) => {
        logger.log("🚀 notifyNearbyFieldExperts triggered");
        const snapshot = event.data;
        if (!snapshot) return;

        const request = snapshot.data();
        const requestId = event.params.requestId;
        const firestore = admin.firestore();
        logger.log("request id..." , requestId);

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

            // Fetch all verified field experts
            const expertsSnapshot = await firestore
                .collection("field-experts")
                .where("verified", "==", true)
                .where("offersConsultation", "==", true)
                .get();

            if (expertsSnapshot.empty) {
                await firestore.collection("consultationRequests").doc(requestId).update({
                    notifiedExpertsCount: 0,
                    notificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
                    status: "no_experts_available",
                    paymentStatus: "unpaid",
                });
                return;
            }

            let matchedCount = 0;
            const notifications: Promise<any>[] = [];
            const expertRequests: Promise<any>[] = [];

            for (const expertDoc of expertsSnapshot.docs) {
                const expert = expertDoc.data();
                const expertId = expertDoc.id;



                // Match on expertise + offersConsultation only (the same source of
                // truth the Top Experts list uses). The old fixed-price
                // consultations[].category gate is gone with hours-based pricing —
                // an expert no longer needs a predefined offering to be matched.
                const expertise: any[] = expert.expertise || [];
                const offersExpertise = checkExpertiseMatch(request.expertiseType, expertise);
                if (!offersExpertise) continue;

                matchedCount++;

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
                    preferences: request.preferences || {},
                    additionalNotes: request.additionalNotes || "",
                    status: "pending",
                    paymentStatus: "unpaid",
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    expiresAt: admin.firestore.Timestamp.fromDate(
                        new Date(Date.now() + MATCH_WINDOW_MS) // shared accept window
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

                // Also push into the field-expert doc's array for quick dashboard reads
                expertRequests.push(
                    firestore.collection("field-experts").doc(expertId).update({
                        pendingConsultationRequests: admin.firestore.FieldValue.arrayUnion({
                            requestId,
                            userId: request.userId,
                            userName: request.userName || "",
                            expertiseType: request.expertiseType,
                            status: "pending",
                            createdAt: new Date().toISOString(),
                        }),
                    })
                );

                // FCM notification to expert (via their users doc where fcmToken lives)
                const expertUserDoc = await firestore.collection("users").doc(expertId).get();
                const expertUserData = expertUserDoc.data();

                if (expertUserData?.fcmToken && expertUserData?.notificationsEnabled !== false) {
                    notifications.push(
                        sendPushNotificationFieldExpert(
                            firestore,
                            expertId,
                            expertUserData.fcmToken,
                            "🔔 New Consultation Request!",
                            `${request.userName || "Someone"} is looking for a ${request.expertiseType} expert.`,
                            {
                                requestId,
                                type: "consultation_request",
                                userId: request.userId,
                                userName: request.userName || "",
                                expertiseType: request.expertiseType,
                                click_action: "OPEN_CONSULTATION_REQUEST",
                            },
                            "consultation_requests"
                        )
                    );
                }
            }

            await Promise.all([...notifications, ...expertRequests]);

            await firestore.collection("consultationRequests").doc(requestId).update({
                notifiedExpertsCount: matchedCount,
                notificationSentAt: admin.firestore.FieldValue.serverTimestamp(),
                status: matchedCount > 0 ? "pending" : "no_experts_available",
                paymentStatus: "unpaid",
            });

            logger.log(
                `✅ notifyNearbyFieldExperts: notified ${matchedCount} experts for request ${requestId}`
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
    { document: "users/{expertId}/incomingConsultations/{requestId}", region: "us-central1" },
    async (event) => {
        const beforeData = event.data?.before.data();
        const afterData = event.data?.after.data();
        if (!beforeData || !afterData) return;

        const { expertId, requestId } = event.params;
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
                (expertUserData
                    ? `${expertUserData.firstName || ""} ${expertUserData.lastName || ""}`.trim()
                    : "") ||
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
            if (userData.fcmToken) {
                await sendPushNotificationFieldExpert(
                    firestore,
                    afterData.userId,
                    userData.fcmToken,
                    "✅ Expert Found!",
                    `${expertName} accepted your consultation request! View their profile and book.`,
                    {
                        requestId,
                        expertId,
                        expertName,
                        type: "consultation_accepted",
                        click_action: "OPEN_EXPERT_PROFILE",
                    }
                );
            }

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
    { region: "us-central1" },
    async (request) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");

            const userId = request.auth.uid;
            const { fieldId, userName, userEmail, expertiseType, preferences, additionalNotes, userProfileImage } =
                request.data;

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
                typeof fieldDoc.data()?.consultationRatePerHour === "number"
                    ? fieldDoc.data()!.consultationRatePerHour
                    : DEFAULT_CONSULTATION_RATE;

            // Snapshot the quote once, at create time. quotedAmount is authoritative
            // for payment; nothing downstream recomputes or re-rounds it.
            const { quotedSubtotal, quotedVat, quotedAmount } = computeConsultationQuote(hours, ratePerHour);

            const requestRef = firestore.collection("consultationRequests").doc();
            const requestId = requestRef.id;

            await requestRef.set({
                requestId,
                userId,
                fieldId,
                userName: userName || "",
                userEmail: userEmail || "",
                userProfileImage: userProfileImage || "",
                expertiseType,
                category: expertiseType,
                preferences: {
                    reason: preferences?.reason || "",
                    experience: preferences?.experience || "",
                    hours,
                    sessionType,
                },
                ratePerHour,
                quotedSubtotal,
                quotedVat,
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

            return { success: true, requestId };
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
    { region: "us-central1" },
    async (request) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");

            const { requestId } = request.data;
            if (!requestId) throw new Error("requestId is required");

            const firestore = admin.firestore();

            const requestDoc = await firestore
                .collection("consultationRequests")
                .doc(requestId)
                .get();

            if (!requestDoc.exists) throw new Error("Consultation request not found");

            const data = requestDoc.data()!;

            if (data.status === "pending" || data.status === "no_experts_available" || data.status === "error") {
                return { status: data.status, requestId };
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

            return { status: data.status, requestId };
        } catch (error: any) {
            logger.error("❌ getConsultationMatchStatus error:", error);
            throw new Error(error.message || "Failed to get match status");
        }
    }
);



export const notifyUserNoFieldExperts = onSchedule(
    { schedule: "every 1 minutes", region: "us-central1", timeZone: "Africa/Lagos" },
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
                const userDoc = await firestore
                    .collection("users")
                    .doc(data.userId)
                    .get();
                const userData = userDoc.data();

                if (userData?.fcmToken) {
                    await sendPushNotificationFieldExpert(
                        firestore,
                        data.userId,
                        userData.fcmToken,
                        "⏰ No Expert Available",
                        "No field experts are currently available for your consultation request. Please try again later.",
                        {
                            requestId,
                            type: "no_experts_available",
                            click_action: "OPEN_CONSULTATION_REQUEST",
                        }
                    );
                }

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
    { schedule: TIMING.SCHEDULER_PAYMENT, region: "us-central1", timeZone: "Africa/Lagos" },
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

            const count = typeof data.paymentReminderCount === "number"
                ? data.paymentReminderCount
                : (data.paymentReminderSent === true ? 1 : 0);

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
                        { requestId, type: "consultation_cancelled_no_payment", click_action: "OPEN_HOME" }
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
                            { requestId, type: "consultation_cancelled_no_payment", click_action: "OPEN_HOME" }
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

// One payment reminder push to the user, telling them how long they have left.
async function sendConsultationPaymentReminder(userId: string, requestId: string, remainingText: string): Promise<void> {
    const userDoc = await firestore.collection("users").doc(userId).get();
    const userData = userDoc.data();
    if (!userData?.fcmToken) return;
    await sendPushNotificationFieldExpert(
        firestore, userId, userData.fcmToken,
        "⏰ Payment Reminder",
        `Complete your consultation payment — you have ${remainingText} left or it will be cancelled.`,
        { requestId, type: "consultation_payment_reminder", click_action: "OPEN_PAYMENT" }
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
    { region: "us-central1" },
    async (request) => {
        try {
            if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
            const callerId = request.auth.uid;

            const { orderId, newStatus } = request.data || {};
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
            if (order.sessionType !== "physical") {
                throw new HttpsError("failed-precondition", "Session status tracking only applies to physical consultations");
            }

            const providerId = order.expertId || order.providerId;
            if (providerId !== callerId) {
                throw new HttpsError("permission-denied", "Unauthorized: only the assigned expert can update this session");
            }

            const currentStatus = order.orderStatus;
            const VALID_TRANSITIONS: Record<string, string[]> = {
                upcoming: ["provider_en_route", "service_started"],
                provider_en_route: ["service_started"],
                service_started: ["completed"],
            };
            const allowedNext = VALID_TRANSITIONS[currentStatus] || [];
            if (!allowedNext.includes(newStatus)) {
                throw new HttpsError("failed-precondition", `Invalid transition: ${currentStatus} → ${newStatus}`);
            }

            // Start-time gate: a provider may not start the session more than the
            // usual join-early grace before its booked time. Fails open (allows)
            // when the date can't be parsed, same philosophy as the call-window
            // gate and the service flow's service_started due-time gate.
            if (newStatus === "service_started") {
                const startInstant = toWatInstant(order.preferredDate || "", order.preferredTime || "");
                if (startInstant) {
                    const earliestMs = startInstant.getTime() - CALL_JOIN_EARLY_GRACE_MIN * 60 * 1000;
                    if (Date.now() < earliestMs) {
                        throw new HttpsError("failed-precondition", "Too early: this session cannot be started before its scheduled time.");
                    }
                }
            }

            await orderRef.update({
                orderStatus: newStatus,
                status: newStatus,
                [`statusHistory.${newStatus}`]: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            const statusMessages: Record<string, { title: string; body: string }> = {
                provider_en_route: {
                    title: "🚗 Expert On The Way!",
                    body: `${order.expertName || order.providerName || "Your expert"} is on the way to your meetup location.`,
                },
                service_started: {
                    title: "📍 Session Started",
                    body: `${order.expertName || order.providerName || "Your expert"} has started your consultation.`,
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
                    { orderId, type: "consultation_status_update", newStatus, click_action: "OPEN_CONSULTATION_DETAILS" }
                );
            }

            logger.log(`✅ Consultation order ${orderId} → ${newStatus} by ${callerId}`);
            return { success: true, orderId, newStatus };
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
    { region: "us-central1" },
    async (request) => {
        try {
            if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
            const callerId = request.auth.uid;

            const { orderId, rating, comment } = request.data || {};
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
                }, { merge: true });
            });

            // Notify the expert of the new rating.
            const expertUserDoc = await firestore.collection("users").doc(expertId).get();
            const expertToken = expertUserDoc.data()?.fcmToken;
            if (expertToken) {
                await sendPushNotificationFieldExpert(
                    firestore, expertId, expertToken,
                    "⭐ New Review",
                    `${userName} rated your consultation ${rating}/5.`,
                    { orderId, type: "consultation_review_received", click_action: "OPEN_CONSULTATION_DETAILS" }
                );
            }

            logger.log(`✅ Consultation review submitted for order ${orderId} by ${callerId}`);
            return { success: true, reviewId: orderId };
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
    { document: "conversations/{conversationId}/messages/{messageId}", region: "us-central1" },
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

            // 1. Maintain the last-message summary the client cannot write itself.
            await convRef.update({
                lastMessage: text.slice(0, 120),
                lastMessageAt: admin.firestore.FieldValue.serverTimestamp(),
                lastSenderId: senderId,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // 2. Notify the OTHER participant.
            const participants: string[] = Array.isArray(conv.participants) ? conv.participants : [];
            const recipientId = participants.find((p) => p !== senderId);
            if (!recipientId) return;

            const senderName = senderId === conv.expertId
                ? (conv.expertName || "Your expert")
                : (conv.userName || "Your client");

            const recipientDoc = await firestore.collection("users").doc(recipientId).get();
            const recipientToken = recipientDoc.data()?.fcmToken;
            if (recipientToken) {
                await sendPushNotificationFieldExpert(
                    firestore, recipientId, recipientToken,
                    senderName,
                    text.slice(0, 120) || "Sent you a message",
                    { conversationId, type: "consultation_message", click_action: "OPEN_CONVERSATION" }
                );
            }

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
    { region: "us-central1", secrets: ["STREAM_API_KEY", "STREAM_API_SECRET"] },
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
                    streamName = isCustomer
                        ? (order.userName || order.clientName || "Customer")
                        : (order.providerName || order.acceptedByName || "Specialist");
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
                        streamName = isCustomer
                            ? (req.userName || req.clientName || "Customer")
                            : (req.acceptedByName || req.providerName || "Specialist");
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

                const orderDoc = !byBookingId.empty
                    ? byBookingId.docs[0]
                    : (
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
                        streamName = isCustomer
                            ? (order.userName || order.clientName || "Customer")
                            : (order.providerName || order.acceptedByName || "Specialist");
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
                await client.upsertUsers([{ id: userId, name: streamName, role: "user" }]);
            } catch (e: any) {
                logger.warn("⚠️ getServiceCallToken upsertUser failed (non-fatal):", e);
            }

            // 4-hour token — plenty for any service booking call
            const token = client.generateUserToken({ user_id: userId, validity_in_seconds: 4 * 3600 });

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
            return { success: true, apiKey, token, userId, callId };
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

    { region: "us-central1", secrets: ["STREAM_API_KEY", "STREAM_API_SECRET"] },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");
            const userId = request.auth.uid;

            const { orderId } = request.data || {};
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
            const callStartedAtMs = await firestore.runTransaction(async (tx) => {
                const freshSnap = await tx.get(orderRef);
                const existing = freshSnap.data()?.callStartedAt;
                if (existing?.toMillis) return existing.toMillis();
                const now = admin.firestore.Timestamp.now();
                tx.update(orderRef, { callStartedAt: now });
                return now.toMillis();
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
            const streamName = isClient
                ? order.userName || "User"
                : order.expertName || order.providerName || "Expert";
            // Both sides join with Stream's built-in "user" role. A custom "expert"
            // role is not defined in the Stream dashboard (or has permissions that deny
            // join/create-call), so minting the expert with role "expert" got their
            // join rejected on-device — the token returned fine but the call could
            // never be established. Keep everyone on the built-in role.
            try {
                await client.upsertUsers([
                    { id: userId, name: streamName, role: "user" },
                ]);
            } catch (e: any) {
                logger.error("⚠️ getStreamVideoToken upsertUser failed (non-fatal):", e);
            }

            const validity = Math.min(Math.max(hours * 3600 + 1800, 3600), 86400);
            const token = client.generateUserToken({ user_id: userId, validity_in_seconds: validity });

            return { success: true, apiKey, token, userId, callStartedAt: callStartedAtMs };
        } catch (error: any) {
            logger.error("❌ getStreamVideoToken error:", error);
            throw new Error(error?.message || "Could not start the video call");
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
    { region: "us-central1" },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");
            const callerId = request.auth.uid;

            const { orderId, mode } = request.data || {};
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
            if (!recipientId) return { success: true, sent: false };

            const lastRingAtMs: number = order.callRingAt?.toMillis?.() ?? 0;
            if (order.callRingingBy === callerId && Date.now() - lastRingAtMs < 20_000) {
                return { success: true, sent: false };
            }
            await orderRef.update({
                callRingAt: admin.firestore.FieldValue.serverTimestamp(),
                callRingingBy: callerId,
            });

            const recipientDoc = await firestore.collection("users").doc(recipientId).get();
            const fcmToken = recipientDoc.data()?.fcmToken;
            if (!fcmToken) return { success: true, sent: false };

            const callerName = isCallerClient
                ? order.userName || "Your client"
                : order.expertName || order.providerName || "Your expert";
            const callMode = mode === "audio" ? "audio" : "video";
            const kind = callMode === "audio" ? "voice" : "video";

            await sendPushNotificationFieldExpert(
                firestore,
                recipientId,
                fcmToken,
                `${callerName} is calling`,
                `Tap to join the ${kind} call for your consultation.`,
                { orderId, type: "consultation_call", click_action: "OPEN_CONSULTATION_CALL", mode: callMode }
            );

            return { success: true, sent: true };
        } catch (error: any) {
            logger.error("❌ notifyConsultationCallPeer error:", error);
            throw new Error(error?.message || "Could not notify the other participant");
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

// Gmail transporter for transactional email (defined at top of module)
// Google Cloud Vision client, lazily initialised (OCR for document verification).
let visionClient: ImageAnnotatorClient | null = null;
function getVisionClient(): ImageAnnotatorClient {
    if (!visionClient) {
        visionClient = new ImageAnnotatorClient();
    }
    return visionClient;
}

// =============================================================================
// EMAIL TEMPLATE SYSTEM
// Beautiful, world-class Projob-branded HTML emails for all auth flows.
// Shared design: dark header, amber accent bar, white content card, clean footer.
// =============================================================================

function buildBaseEmail(params: {
    preheader: string;
    headerTitle: string;
    headerEmoji: string;
    bodyHtml: string;
}): string {
    const year = new Date().getFullYear();
    const appUrl = PRODUCTION_ORIGINS[0] || "https://projob.ng";
    return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>${params.headerTitle} — Projob</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap');
    *{box-sizing:border-box;margin:0;padding:0;}
    body{font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#f1f5f9;color:#1e293b;-webkit-font-smoothing:antialiased;}
    table{border-collapse:collapse;mso-table-lspace:0;mso-table-rspace:0;}
    img{border:0;max-width:100%;}
    .email-wrapper{width:100%;background-color:#f1f5f9;padding:40px 16px;}
    .email-card{max-width:600px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 24px rgba(0,0,0,0.08);}
    .email-header{background:#0f172a;padding:24px 32px;}
    .email-accent-bar{height:4px;background:linear-gradient(90deg,#FFDB58 0%,#F59E0B 50%,#FFDB58 100%);}
    .email-title-block{background:linear-gradient(160deg,#0f172a 0%,#1e293b 100%);padding:40px 40px 36px;text-align:center;}
    .email-content{padding:40px 40px 32px;}
    .greeting{font-size:17px;font-weight:700;color:#0f172a;margin-bottom:12px;}
    .body-text{font-size:15px;color:#475569;line-height:1.75;margin-bottom:16px;}
    .feature-list{background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:8px 20px;margin:24px 0;}
    .feature-item{display:flex;align-items:flex-start;gap:14px;padding:14px 0;border-bottom:1px solid #f1f5f9;}
    .feature-item:last-child{border-bottom:none;}
    .feature-icon{width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#FFDB58,#F59E0B);display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0;margin-top:1px;text-align:center;line-height:32px;}
    .feature-text{font-size:14px;color:#334155;line-height:1.6;}
    .feature-label{font-size:13px;font-weight:700;color:#0f172a;display:block;margin-bottom:2px;}
    .cta-block{text-align:center;margin:32px 0 24px;}
    .cta-btn{display:inline-block;background:linear-gradient(135deg,#FFDB58 0%,#F59E0B 100%);color:#0f172a;font-size:15px;font-weight:800;text-decoration:none;padding:16px 40px;border-radius:50px;letter-spacing:-0.2px;box-shadow:0 4px 16px rgba(245,158,11,0.40);}
    .info-card{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin:20px 0;}
    .info-row{display:flex;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid #f1f5f9;}
    .info-row:last-child{border-bottom:none;}
    .security-note{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:14px 18px;margin-top:20px;font-size:13px;color:#166534;line-height:1.6;}
    .warning-note{background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 18px;margin-top:20px;font-size:13px;color:#92400e;line-height:1.6;}
    .email-footer{background:#f8fafc;border-top:1px solid #e2e8f0;padding:24px 40px;text-align:center;}
    .footer-text{font-size:12px;color:#94a3b8;line-height:1.7;}
    .footer-link{color:#64748b;text-decoration:underline;}
    @media(max-width:600px){.email-content{padding:28px 22px 24px;}.email-title-block{padding:30px 22px;}.email-footer{padding:20px 22px;}.cta-btn{padding:14px 28px;}.email-header{padding:20px 22px;}}
  </style>
</head>
<body>
  <div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:#f1f5f9;">${params.preheader}&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;</div>
  <div class="email-wrapper">
    <div class="email-card">

      <!-- Header -->
      <div class="email-header">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="vertical-align:middle;">
              <table cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <div style="width:36px;height:36px;border-radius:10px;background:linear-gradient(135deg,#FFDB58,#F59E0B);text-align:center;line-height:36px;">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="#0f172a" style="vertical-align:middle;"><path d="M14 4.4375C15.3462 4.4375 16.4375 3.34619 16.4375 2H17.5625C17.5625 3.34619 18.6538 4.4375 20 4.4375V5.5625C18.6538 5.5625 17.5625 6.65381 17.5625 8H16.4375C16.4375 6.65381 15.3462 5.5625 14 5.5625V4.4375ZM1 11C4.31371 11 7 8.31371 7 5H9C9 8.31371 11.6863 11 15 11V13C11.6863 13 9 15.6863 9 19H7C7 15.6863 4.31371 13 1 13V11ZM17.25 14C17.25 15.7949 15.7949 17.25 14 17.25V18.75C15.7949 18.75 17.25 20.2051 17.25 22H18.75C18.75 20.2051 20.2051 18.75 22 18.75V17.25C20.2051 17.25 18.75 15.7949 18.75 14H17.25Z"/></svg>
                    </div>
                  </td>
                  <td style="vertical-align:middle;padding-left:12px;">
                    <span style="font-size:20px;font-weight:900;color:#ffffff;letter-spacing:-0.5px;">Projob</span>
                    <span style="font-size:10px;color:#FFDB58;font-weight:600;margin-left:8px;text-transform:uppercase;letter-spacing:1.5px;">Trusted Services</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </div>

      <!-- Amber accent bar -->
      <div class="email-accent-bar"></div>

      <!-- Dark title block -->
      <div class="email-title-block">
        <div style="font-size:44px;margin-bottom:14px;">${params.headerEmoji}</div>
        <h1 style="font-size:26px;font-weight:900;color:#ffffff;letter-spacing:-0.5px;margin:0;line-height:1.2;">${params.headerTitle}</h1>
      </div>

      <!-- Body content -->
      <div class="email-content">
        ${params.bodyHtml}
      </div>

      <!-- Footer -->
      <div class="email-footer">
        <p class="footer-text">
          &copy; ${year} Projob Technologies Ltd. All rights reserved.<br/>
          <a href="${appUrl}" class="footer-link">Visit Projob</a> &nbsp;&middot;&nbsp;
          <a href="${appUrl}/help" class="footer-link">Help Center</a> &nbsp;&middot;&nbsp;
          <a href="${appUrl}/privacy" class="footer-link">Privacy Policy</a>
        </p>
        <p class="footer-text" style="margin-top:10px;font-size:11px;color:#cbd5e1;">
          You're receiving this email because you have a Projob account.<br/>
          Projob Technologies Ltd &mdash; Lagos, Nigeria.
        </p>
      </div>

    </div>
  </div>
</body>
</html>`;
}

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
        const appUrl = PRODUCTION_ORIGINS[0] || "https://projob.ng";

        if (!email) {
            logger.log("sendWelcomeEmail: no email on user doc, skipping");
            return;
        }

        const isProvider = role === "provider";

        const clientBody = `
          <p class="greeting">Hi ${firstName}! 👋</p>
          <p class="body-text">
            Welcome to <strong style="color:#0f172a;">Projob</strong> — Nigeria's most trusted platform for booking verified, skilled service professionals.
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
            Welcome to <strong style="color:#0f172a;">Projob for Professionals</strong> — the platform built to help independent service experts build a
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
                Submit your credentials for Projob verification. A verified badge earns you priority placement and significantly higher booking rates.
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
            &#128176; <strong>Zero setup fee &mdash; guaranteed payouts.</strong> Escrow funds unlock automatically upon job confirmation, transferred directly into your Projob wallet.
          </div>
        `;

        const html = buildBaseEmail({
            preheader: isProvider
                ? `Welcome to Projob, ${firstName}! Set up your profile and start accepting bookings today.`
                : `Welcome to Projob, ${firstName}! Browse expert professionals and book your first service.`,
            headerTitle: isProvider ? `Welcome Aboard, ${firstName}!` : `Welcome to Projob, ${firstName}!`,
            headerEmoji: isProvider ? "🚀" : "🎉",
            bodyHtml: isProvider ? providerBody : clientBody,
        });

        try {
            await sendMailWithRetry({
                from: "Projob <eazybuka@gmail.com>",
                to: email,
                subject: isProvider
                    ? `Welcome to Projob! Your provider account is ready 🚀`
                    : `Welcome to Projob! Let's get you started 🎉`,
                html,
            });
            logger.log(`✅ Welcome email (${role}) sent to ${email}`);
        } catch (error: any) {
            logger.error("❌ Error sending welcome email:", error.message);
        }
    }
);

// Phone verified confirmation email — called from client after OTP success
interface SendPhoneVerifiedEmailData {
    phoneNumber: string;
    fingerprintId?: string;
}
export const sendPhoneVerifiedEmail = onCall<SendPhoneVerifiedEmailData>(
    { region: "us-central1", secrets: ["EMAIL_PASSWORD"] },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "Must be authenticated.");
        }
        const { phoneNumber } = request.data;
        const userId = request.auth.uid;
        const appUrl = PRODUCTION_ORIGINS[0] || "https://projob.ng";

        const userDoc = await firestore.collection("users").doc(userId).get();
        if (!userDoc.exists) {
            throw new HttpsError("not-found", "User profile not found.");
        }
        const userData = userDoc.data()!;
        const email = userData.email;
        const firstName = userData.firstName || "there";

        if (!email) {
            logger.log("sendPhoneVerifiedEmail: no email on record, skipping");
            return { success: true };
        }

        await checkEmailRateLimit("phoneVerified", userId, 5, request.data.fingerprintId);

        const verifiedAt = new Date().toLocaleString("en-NG", {
            timeZone: "Africa/Lagos",
            dateStyle: "long",
            timeStyle: "short",
        });

        const bodyHtml = `
          <p class="greeting">Hi ${firstName},</p>
          <p class="body-text">
            Your phone number has been <strong style="color:#166534;">successfully verified</strong> on Projob.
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
            Projob will <strong>never</strong> ask for your OTP, password, or payment details over email or phone.
          </p>
        `;

        const html = buildBaseEmail({
            preheader: `Your Projob phone number ${phoneNumber} has been verified successfully.`,
            headerTitle: "Phone Number Verified",
            headerEmoji: "✅",
            bodyHtml,
        });

        try {
            await sendMailWithRetry({
                from: "Projob Security <eazybuka@gmail.com>",
                to: email,
                subject: "Your phone number has been verified ✅ — Projob",
                html,
            });
            logger.log(`✅ Phone verified email sent to ${email}`);
            return { success: true };
        } catch (error: any) {
            logger.error("❌ Error sending phone verified email:", error.message);
            return { success: false };
        }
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
        const appUrl = PRODUCTION_ORIGINS[0] || "https://projob.ng";

        if (!email) {
            logger.log("sendProviderVerifiedEmail: no email, skipping");
            return;
        }

        const bodyHtml = `
          <p class="greeting">Congratulations, ${firstName}! &#127881;</p>
          <p class="body-text">
            We've reviewed your credentials and are thrilled to confirm that your
            <strong style="color:#0f172a;">Projob Provider account is now fully verified</strong>.
            Your profile now displays the trusted Projob Verified badge.
          </p>
          <div class="feature-list">
            <div class="feature-item">
              <div class="feature-icon">&#9989;</div>
              <div class="feature-text">
                <span class="feature-label">Verified Badge Active</span>
                Your profile now carries the Projob Verified mark — instantly boosting client confidence and your booking conversion rate.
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
                Only verified providers can receive official Projob client reviews — the most trusted social proof on the platform.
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
            preheader: `Great news ${firstName} — your Projob provider account has been verified! Start accepting bookings now.`,
            headerTitle: "Your Account is Verified!",
            headerEmoji: "🏅",
            bodyHtml,
        });

        try {
            await sendMailWithRetry({
                from: "Projob Team <eazybuka@gmail.com>",
                to: email,
                subject: `You're now a Verified Projob Provider 🏅 — ${firstName}, start accepting bookings!`,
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
    { region: "us-central1", secrets: ["EMAIL_PASSWORD"] },
    async (request) => {
        const { email } = request.data;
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
                return { success: true }; // Don't reveal the account doesn't exist
            }
            logger.error("sendPasswordResetLink: generatePasswordResetLink failed:", err.message);
            throw new HttpsError("internal", "Failed to generate reset link. Please try again.");
        }

        const bodyHtml = `
          <p class="greeting">Hi there,</p>
          <p class="body-text">
            We received a request to reset the password for the Projob account associated with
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
              <div style="font-size:14px;color:#334155;line-height:1.6;padding-top:4px;">Click the button above to open a secure Projob page where you can enter your new password.</div>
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
            &#128737; <strong>Security reminder:</strong> Projob will <em>never</em> ask for your password, OTP, or payment details over email or phone. If you receive such a request, please report it immediately.
          </div>
        `;

        const html = buildBaseEmail({
            preheader: "Reset your Projob password — your secure link is inside. Expires in 1 hour.",
            headerTitle: "Password Reset Request",
            headerEmoji: "🔐",
            bodyHtml,
        });

        try {
            await sendMailWithRetry({
                from: "Projob Security <eazybuka@gmail.com>",
                to: email,
                subject: "Reset your Projob password 🔐",
                html,
            });
            logger.log(`✅ Password reset email sent to ${email}`);
            return { success: true };
        } catch (err: any) {
            logger.error("❌ Error sending password reset email:", err.message);
            throw new HttpsError("internal", "Failed to send reset email. Please try again.");
        }
    }
);

interface CheckContactAvailabilityData {
    phoneNumber?: string;
    email?: string;
    fingerprintId?: string;
}

const CONTACT_AVAILABILITY_COOLDOWN_MS = 3 * 1000;
const CONTACT_AVAILABILITY_DAILY_CAP = 30;

// checkContactAvailability takes an arbitrary phone/email on every call, so —
// unlike checkPhoneOtpRateLimit or checkEmailRateLimit — there's no stable
// per-value key to throttle: an attacker enumerating accounts sends a
// different value each time. The only stable identity available before auth
// is the caller itself, so this keys on device fingerprint and, as a
// fallback that also catches fingerprint-stripped requests, the request IP.
async function enforceContactAvailabilityRateLimit(fingerprintId: string | undefined, ip: string): Promise<void> {
    const now = Date.now();

    const checkAndBump = async (docId: string) => {
        const ref = firestore.collection("contactAvailabilityRateLimits").doc(docId);
        await firestore.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const data = snap.data();

            if (data?.lastCheckedAt && now - data.lastCheckedAt < CONTACT_AVAILABILITY_COOLDOWN_MS) {
                throw new HttpsError("resource-exhausted", "Please slow down and try again in a moment.");
            }

            const windowStillOpen = !!data?.windowStart && now - data.windowStart < DAY_MS;
            const count = windowStillOpen ? data!.count : 0;
            if (count >= CONTACT_AVAILABILITY_DAILY_CAP) {
                throw new HttpsError("resource-exhausted", "Too many requests. Please try again later.");
            }

            tx.set(ref, {
                lastCheckedAt: now,
                windowStart: windowStillOpen ? data!.windowStart : now,
                count: count + 1,
            });
        });
    };

    await checkAndBump(`ip_${ip}`);
    if (fingerprintId) {
        await checkAndBump(`fp_${fingerprintId}`);
    }
}

// Pre-signup check: does this phone number and/or email already belong to an
// account? Called before the client requests a phone OTP so a repeat signup
// on an existing number/email is rejected up front instead of silently
// re-authenticating into the existing account (Firebase's signInWithPhoneNumber
// behavior for an already-registered number) or only surfacing the collision
// after OTP verification (Firebase's behavior for an already-registered email).
// Intentionally unauthenticated — it must run before the user has any session.
export const checkContactAvailability = onCall<CheckContactAvailabilityData>(
    {
        region: "us-central1",
    },
    async (request) => {
        const { phoneNumber, email, fingerprintId } = request.data;

        if (!phoneNumber && !email) {
            throw new HttpsError(
                "invalid-argument",
                "A phone number or email is required"
            );
        }

        const ip = request.rawRequest?.ip || "unknown";
        await enforceContactAvailabilityRateLimit(fingerprintId, ip);

        const result = {
            phoneTaken: false,
            emailTaken: false,
        };

        if (phoneNumber) {
            try {
                await admin.auth().getUserByPhoneNumber(phoneNumber);
                result.phoneTaken = true;
            } catch (error: any) {
                if (error.code !== "auth/user-not-found") {
                    logger.error("checkContactAvailability phone lookup error:", error);
                    throw new HttpsError("internal", "Could not verify phone number availability");
                }
            }
        }

        if (email) {
            try {
                await admin.auth().getUserByEmail(email);
                result.emailTaken = true;
            } catch (error: any) {
                if (error.code !== "auth/user-not-found") {
                    logger.error("checkContactAvailability email lookup error:", error);
                    throw new HttpsError("internal", "Could not verify email availability");
                }
            }
        }

        return result;
    }
);

const PHONE_OTP_COOLDOWN_SCHEDULE_SEC = [30, 60, 120, 240, 600]; // stays at 600s once exhausted
// The escalating cooldown above is the real defense (by the 5th attempt you're
// already waiting 10min between tries, capping abuse velocity on its own) — this
// daily cap is just a backstop. Kept generous because SMS delivery in this app's
// market (Nigeria) is known to be unreliable, so legitimate retries (didn't
// arrive, resend; typo'd a field, restart signup) can add up fast — a low cap
// here would turn "SMS didn't arrive" into "locked out for a day."
const PHONE_OTP_DAILY_CAP = 20;
const PHONE_OTP_FINGERPRINT_DAILY_CAP = 15;

// "45m" / "3h" / "3h 20m" / "less than a minute" — used in the daily-cap error
// message so users get an actual ETA instead of a vague "try again tomorrow"
// (the window resets 24h from their first request, not at midnight).
function formatRetryAfter(totalSeconds: number): string {
    const s = Math.max(totalSeconds, 0);
    const hours = Math.floor(s / 3600);
    const minutes = Math.ceil((s % 3600) / 60);
    if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    if (minutes > 0) return `${minutes}m`;
    return "less than a minute";
}

// Exponential per-number cooldown (escalates with attemptCount within a rolling
// 24h window) plus a daily cap, mirroring checkEmailRateLimit's shape but with
// an escalating wait instead of a flat one. Also keyed by device fingerprint so
// one browser cycling through numbers is caught even though each number is
// under its own cap. signInWithPhoneNumber talks directly to Firebase Identity
// Platform (not through this backend), so this only protects requests that go
// through our own UI — it's not a substitute for Firebase's own reCAPTCHA/quota.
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
                    { waitSeconds }
                );
            }

            if (attemptCount >= dailyCap) {
                const resetAt = data!.windowStart + DAY_MS;
                const retryAfterSeconds = Math.ceil((resetAt - now) / 1000);
                throw new HttpsError(
                    "resource-exhausted",
                    `Too many verification code requests today. Please try again in ${formatRetryAfter(retryAfterSeconds)}.`,
                    { retryAfterSeconds, resetAt }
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
// (runs before the user has any session), same as checkContactAvailability.
export const checkPhoneOtpRateLimit = onCall<CheckPhoneOtpRateLimitData>(
    { region: "us-central1" },
    async (request) => {
        const { phoneNumber, fingerprintId } = request.data;
        if (!phoneNumber || typeof phoneNumber !== "string") {
            throw new HttpsError("invalid-argument", "A valid phone number is required.");
        }
        await enforcePhoneOtpRateLimit(phoneNumber.trim(), fingerprintId);
        return { success: true };
    }
);

interface CreateUserCollectionsData {
    firstName: string;
    lastName: string;
    email: string;
    phoneNumber: string;
    gender?: string;
    referralCode?: string;
    location: {
        latitude: number;
        longitude: number;
        accuracy: number;
    };
    locationEnabled: boolean;
    notificationsEnabled: boolean;
    role: string;
}

export const createUserCollections = onCall<CreateUserCollectionsData>(
    {
        region: "us-central1"
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                "unauthenticated",
                "User must be authenticated"
            );
        }

        const {
            firstName,
            lastName,
            email,
            phoneNumber,
            gender,
            referralCode,
            location,
            locationEnabled,
            notificationsEnabled,
            role,
        } = request.data;

        // Validate required permissions
        if (!locationEnabled || !notificationsEnabled) {
            throw new HttpsError(
                "failed-precondition",
                "Location and notifications must be enabled to continue"
            );
        }

        // Validate location data
        if (!location || isNaN(location.latitude) ||
            isNaN(location.longitude)) {
            throw new HttpsError(
                "invalid-argument",
                "Valid location coordinates are required"
            );
        }

        if (location.latitude < -90 || location.latitude > 90) {
            throw new HttpsError(
                "invalid-argument",
                "Invalid latitude value"
            );
        }

        if (location.longitude < -180 || location.longitude > 180) {
            throw new HttpsError(
                "invalid-argument",
                "Invalid longitude value"
            );
        }

        const userId = request.auth.uid;

        // Defense in depth: signInWithPhoneNumber silently re-authenticates into
        // an existing account when the phone number is already registered (it
        // does not error), so a repeat signup can reach this point for a UID
        // that already has a profile. Without this check the batch.set() below
        // would silently overwrite that profile (resetting verified,
        // profileComplete, gender, referralCode, etc). checkContactAvailability
        // is the primary guard (run before OTP send); this is the backstop.
        const existingUserDoc = await firestore.collection("users").doc(userId).get();
        if (existingUserDoc.exists) {
            throw new HttpsError(
                "already-exists",
                "An account already exists for this phone number. Please sign in instead."
            );
        }

        const batch = firestore.batch();

        try {
            const geoPoint = new admin.firestore.GeoPoint(
                location.latitude,
                location.longitude
            );

            const userRef = firestore.collection("users").doc(userId);
            batch.set(userRef, {
                userId,
                firstName,
                lastName,
                email,
                role,
                phoneNumber,
                gender: gender || null,
                referralCode: referralCode || null,

                // Location data
                location: geoPoint,
                locationAccuracy: location.accuracy,
                locationUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),

                verified: false,
                locationEnabled,
                notificationsEnabled,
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
                amountEarned: 0,
                courses: [],
                upcomingConsultations: [],
                upcomingExams: [],
                bookings: [],
                completedExams: [],
                completedConsultations: [],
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
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            const settingsRef = firestore.collection("settings").doc(userId);
            batch.set(settingsRef, {
                userId,
                notifications: {
                    email: true,
                    push: notificationsEnabled,
                    sms: false,
                },
                privacy: {
                    profileVisibility: "public",
                    showEmail: false,
                    showPhoneNumber: false,
                },
                language: "en",
                theme: "light",
                locationServices: locationEnabled,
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
                    isOnline: false,
                    locationUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            }

            await batch.commit();

            logger.log(`User collections created for ${userId} with location: ${location.latitude}, ${location.longitude}`);

            return {
                success: true,
                message: "User collections created successfully",
                userId,
            };
        } catch (error) {
            logger.error("Error creating user collections:", error);
            throw new HttpsError(
                "internal",
                "Failed to create user collections"
            );
        }
    }
);

interface UpdateUserEmailData {
    email: string;
}

// Update user email after phone verification
export const updateUserEmail = onCall<UpdateUserEmailData>(
    {
        region: "us-central1"
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                "unauthenticated",
                "User must be authenticated"
            );
        }

        const { email } = request.data;
        const userId = request.auth.uid;

        try {
            await admin.auth().updateUser(userId, { email });

            await firestore.collection("users").doc(userId).update({
                email,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            return { success: true };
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
        region: "us-central1"
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                "unauthenticated",
                "User must be authenticated to use OCR"
            );
        }

        const { imageBase64 } = request.data;

        if (!imageBase64) {
            throw new HttpsError(
                "invalid-argument",
                "Image data is required"
            );
        }

        try {
            logger.log(`Processing OCR for user: ${request.auth.uid}`);

            // Get Vision client (lazy initialization)
            const client = getVisionClient();

            // Prepare the image for Vision API
            const visionRequest = {
                image: {
                    content: imageBase64,
                },
                features: [
                    {
                        type: 'DOCUMENT_TEXT_DETECTION',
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
                    text: '',
                    message: 'No text detected in image',
                };
            }

            const extractedText = fullTextAnnotation.text;

            return {
                success: true,
                text: extractedText,
                message: 'Text extracted successfully',
            };

        } catch (error: any) {
            logger.error('Vision API Error:', error);
            throw new HttpsError(
                'internal',
                'Failed to extract text from image',
                error.message
            );
        }
    }
);

// Extract date from document image using Google Cloud Vision
export const extractDateFromDocument = onCall<ExtractTextData>(
    {
        region: "us-central1"
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                "unauthenticated",
                "User must be authenticated"
            );
        }

        const { imageBase64 } = request.data;

        if (!imageBase64) {
            throw new HttpsError(
                "invalid-argument",
                "Image data is required"
            );
        }

        try {
            logger.log(`Processing date extraction for user: ${request.auth.uid}`);

            // Get Vision client (lazy initialization)
            const client = getVisionClient();

            // Call Vision API
            const visionRequest = {
                image: { content: imageBase64 },
                features: [{ type: 'DOCUMENT_TEXT_DETECTION' }],
            };

            const [result] = await client.annotateImage(visionRequest);
            const text = result.fullTextAnnotation?.text || '';

            if (!text) {
                logger.log("No text detected");
                return {
                    success: false,
                    text: '',
                    dates: [],
                    message: 'No text detected in image',
                };
            }

            logger.log(`Extracted text length: ${text.length} characters`);

            // Extract dates using regex patterns
            const datePatterns = [
                // Expiry patterns
                /(?:exp(?:iry)?\.?\s*(?:date)?\.?\s*:?\s*)(\d{1,2}[\s/-]*\d{1,2}(?:[\s/-]*\d{2,4})?)/gi,
                /(?:valid\s+until|expires?|expiry)[\s:]+(\d{1,2}[\s/-]*\d{1,2}(?:[\s/-]*\d{2,4})?)/gi,
                // General date patterns
                /(\d{1,2}[\s/-]+\d{1,2}[\s/-]+\d{2,4})/g,
                /(\d{2}[\s/-]+\d{2})/g, // MM/YY format
            ];

            const foundDates: string[] = [];

            datePatterns.forEach(pattern => {
                const matches = text.matchAll(pattern);
                for (const match of matches) {
                    const dateStr = match[1] || match[0];
                    if (dateStr && dateStr.trim()) {
                        foundDates.push(dateStr.trim());
                    }
                }
            });

            // Remove duplicates
            const uniqueDates = [...new Set(foundDates)];

            logger.log(`Found ${uniqueDates.length} potential dates`);

            return {
                success: true,
                text: text,
                dates: uniqueDates,
                message: uniqueDates.length > 0
                    ? `Found ${uniqueDates.length} potential date(s)`
                    : 'No dates detected',
            };

        } catch (error: any) {
            logger.error('Vision API Error:', error);
            throw new HttpsError(
                'internal',
                'Failed to extract dates',
                error.message
            );
        }
    }
);

// ============================================================================
// EVENT & TICKETING SYSTEM: PAYMENTS, TICKETS & GATE CHECK-IN
// ============================================================================

export const initializeTicketPayment = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");
            const userId = request.auth.uid;
            const { eventId, selectedTiers, email, origin, attendeeDetails } = request.data;

            if (!eventId || !email || !selectedTiers || !Array.isArray(selectedTiers) || selectedTiers.length === 0) {
                throw new Error("Missing required parameters: eventId, email, selectedTiers");
            }

            const eventDoc = await firestore.collection("events").doc(eventId).get();
            if (!eventDoc.exists) throw new Error("Event not found");
            const eventData = eventDoc.data()!;

            if (eventData.status !== "published" && eventData.status !== "Active") {
                throw new Error("This event is pending admin review and cannot accept ticket purchases yet.");
            }

            // Calculate totals and validate stock
            let subtotal = 0;
            let totalQuantity = 0;
            const orderItems: any[] = [];
            const availableTiers = eventData.ticketTiers || [];

            for (const item of selectedTiers) {
                const tier = availableTiers.find((t: any) => t.id === item.tierId);
                if (!tier) throw new Error(`Ticket tier '${item.tierId}' not found`);
                if (tier.remainingStock < item.quantity) {
                    throw new Error(`Not enough tickets remaining for ${tier.name}`);
                }
                const unitPrice = Number(tier.price) || 0;
                const itemSubtotal = unitPrice * item.quantity;
                subtotal += itemSubtotal;
                totalQuantity += item.quantity;

                orderItems.push({
                    tierId: tier.id,
                    tierName: tier.name,
                    unitPrice,
                    quantity: item.quantity,
                    subtotal: itemSubtotal,
                });
            }

            if (totalQuantity <= 0) throw new Error("Please select at least 1 ticket");

            // Platform fee (5%) and VAT (7.5%)
            const platformFee = Math.round(subtotal * 0.05);
            const vat = Math.round((subtotal + platformFee) * 0.075);
            const grandTotal = subtotal + platformFee + vat;

            if (grandTotal <= 0) {
                throw new Error("This order has no paid items. Please use claimFreeTicket.");
            }

            const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";
            const reference = `ticket_${eventId}_${userId}_${Date.now()}`;

            const response = await axios.post(
                "https://api.paystack.co/transaction/initialize",
                {
                    email,
                    amount: grandTotal * 100, // in kobo
                    currency: "NGN",
                    reference,
                    callback_url: resolveCallbackUrl(origin),
                    metadata: {
                        userId,
                        eventId,
                        providerId: eventData.providerId || eventData.userId || "",
                        eventTitle: eventData.title || eventData.eventName || "Event",
                        paymentType: "ticket",
                        orderItems,
                        totalQuantity,
                        subtotal,
                        platformFee,
                        vat,
                        grandTotal,
                        attendeeDetails: attendeeDetails || {},
                    },
                    channels: ["card", "bank", "ussd", "qr", "mobile_money", "bank_transfer"],
                },
                {
                    headers: {
                        Authorization: `Bearer ${paystackSecretKey}`,
                        "Content-Type": "application/json",
                    },
                }
            );

            if (response.data.status) {
                await firestore.collection("payments").doc(reference).set({
                    userId,
                    eventId,
                    providerId: eventData.providerId || eventData.userId || "",
                    amount: grandTotal,
                    subtotal,
                    platformFee,
                    vat,
                    reference,
                    selectedTiers: orderItems,
                    totalQuantity,
                    attendeeDetails: attendeeDetails || {},
                    access_code: response.data.data.access_code,
                    status: "pending",
                    paymentType: "ticket",
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                return {
                    success: true,
                    authorization_url: response.data.data.authorization_url,
                    access_code: response.data.data.access_code,
                    reference,
                };
            } else {
                throw new Error("Failed to initialize ticket payment with Paystack");
            }
        } catch (error: any) {
            logger.error("❌ initializeTicketPayment error:", error);
            throw new Error(error.message || "Failed to initialize ticket payment");
        }
    }
);

export const verifyTicketPayment = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true },
    async (request: any) => {
        try {
            const { reference } = request.data || {};
            if (!reference) throw new Error("Payment reference is required");

            const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";

            // 1. Verify with Paystack
            const response = await axios.get(
                `https://api.paystack.co/transaction/verify/${reference}`,
                { headers: { Authorization: `Bearer ${paystackSecretKey}` } }
            );

            if (!response.data.status || response.data.data.status !== "success") {
                throw new Error("Payment verification failed - transaction not successful");
            }

            // 2. Load payment record
            const paymentDoc = await firestore.collection("payments").doc(reference).get();
            if (!paymentDoc.exists) throw new Error("Ticket payment record not found");
            const paymentData = paymentDoc.data()!;
            const { eventId, providerId, selectedTiers, attendeeDetails, grandTotal, subtotal, platformFee, vat, totalQuantity } = paymentData;

            const userId = request.auth?.uid || paymentData.userId;
            if (!userId) throw new Error("User identifier not found for this payment");

            // Idempotency: check if order already exists
            const orderQuery = await firestore.collection("eventOrders").where("paymentReference", "==", reference).limit(1).get();
            if (!orderQuery.empty) {
                const existingOrder = orderQuery.docs[0];
                return {
                    success: true,
                    message: "Order already confirmed",
                    orderId: existingOrder.id,
                    eventId,
                };
            }

            // Fetch Event & User
            const eventDoc = await firestore.collection("events").doc(eventId).get();
            if (!eventDoc.exists) throw new Error("Event not found");
            const eventData = eventDoc.data()!;

            const userDoc = await firestore.collection("users").doc(userId).get();
            const userData = userDoc.data() || {};
            const buyerName = userData.firstName
                ? `${userData.firstName} ${userData.lastName || ""}`.trim()
                : userData.userName || attendeeDetails?.name || "Guest";

            const orderId = `EVO_${Date.now()}_${Math.random().toString(36).substring(2, 7).toUpperCase()}`;

            // Execute atomic transaction: decrement stock, save order & ticket passes
            await firestore.runTransaction(async (transaction) => {
                const freshEventDoc = await transaction.get(firestore.collection("events").doc(eventId));
                if (!freshEventDoc.exists) throw new Error("Event doc missing");
                const freshData = freshEventDoc.data()!;
                const updatedTiers = (freshData.ticketTiers || []).map((tier: any) => {
                    const matchedItem = (selectedTiers || []).find((it: any) => it.tierId === tier.id);
                    if (matchedItem) {
                        return {
                            ...tier,
                            remainingStock: Math.max(0, (tier.remainingStock || 0) - matchedItem.quantity),
                        };
                    }
                    return tier;
                });

                transaction.update(firestore.collection("events").doc(eventId), {
                    ticketTiers: updatedTiers,
                    totalTicketsSold: admin.firestore.FieldValue.increment(totalQuantity || 1),
                    grossRevenue: admin.firestore.FieldValue.increment(subtotal || grandTotal || 0),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                // Create Order doc
                const orderRef = firestore.collection("eventOrders").doc(orderId);
                transaction.set(orderRef, {
                    id: orderId,
                    userId,
                    userName: buyerName,
                    userEmail: userData.email || attendeeDetails?.email || "",
                    userPhone: userData.phone || attendeeDetails?.phone || "",
                    eventId,
                    eventTitle: eventData.title || eventData.eventName || "Event",
                    eventBannerUrl: eventData.bannerUrl || eventData.eventBannerUrl || "",
                    eventStartDateTime: eventData.startDateTime || "",
                    venueDisplay: eventData.venueName || eventData.venueAddress || (eventData.eventType === "virtual" ? "Virtual Event" : "Venue TBA"),
                    providerId: providerId || eventData.providerId || eventData.userId || "",
                    items: selectedTiers || [],
                    totalQuantity: totalQuantity || 1,
                    subtotal: subtotal || 0,
                    platformFee: platformFee || 0,
                    vat: vat || 0,
                    grandTotal: grandTotal || 0,
                    paymentStatus: "paid",
                    paymentReference: reference,
                    paidAt: admin.firestore.FieldValue.serverTimestamp(),
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                // Create individual tickets
                let ticketIndex = 1;
                for (const item of (selectedTiers || [])) {
                    for (let q = 0; q < item.quantity; q++) {
                        const ticketId = `TKT_${orderId}_${ticketIndex++}`;
                        const ticketCode = `${eventId.substring(0, 4).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
                        const qrPayload = JSON.stringify({
                            ticketId,
                            ticketCode,
                            eventId,
                            tierId: item.tierId,
                            userId,
                        });

                        const ticketRef = firestore.collection("eventTickets").doc(ticketId);
                        transaction.set(ticketRef, {
                            id: ticketId,
                            orderId,
                            eventId,
                            eventTitle: eventData.title || eventData.eventName || "Event",
                            eventBannerUrl: eventData.bannerUrl || eventData.eventBannerUrl || "",
                            eventStartDateTime: eventData.startDateTime || "",
                            venueDisplay: eventData.venueName || eventData.venueAddress || (eventData.eventType === "virtual" ? "Virtual Event" : "Venue TBA"),
                            providerId: providerId || eventData.providerId || eventData.userId || "",
                            userId,
                            attendeeName: attendeeDetails?.name || buyerName,
                            attendeeEmail: attendeeDetails?.email || userData.email || "",
                            attendeePhone: attendeeDetails?.phone || userData.phone || "",
                            tierId: item.tierId,
                            tierName: item.tierName,
                            pricePaid: item.unitPrice,
                            ticketCode,
                            qrPayload,
                            status: "valid",
                            createdAt: admin.firestore.FieldValue.serverTimestamp(),
                        });

                        // Add to attendees subcollection for host
                        const attendeeRef = firestore.collection("events").doc(eventId).collection("attendees").doc(ticketId);
                        transaction.set(attendeeRef, {
                            ticketId,
                            orderId,
                            buyerName,
                            attendeeName: attendeeDetails?.name || buyerName,
                            email: userData.email || attendeeDetails?.email || "",
                            tierName: item.tierName,
                            amount: item.unitPrice,
                            quantity: 1,
                            status: "valid",
                            checkedIn: false,
                            createdAt: admin.firestore.FieldValue.serverTimestamp(),
                        });
                    }
                }

                // Update payment record
                transaction.update(firestore.collection("payments").doc(reference), {
                    status: "success",
                    orderId,
                    verifiedAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            });

            return {
                success: true,
                message: "Ticket order confirmed",
                orderId,
                eventId,
            };
        } catch (error: any) {
            logger.error("❌ verifyTicketPayment error:", error);
            throw new Error(error.message || "Failed to verify ticket payment");
        }
    }
);

export const claimFreeTicket = onCall(
    { region: "us-central1", cors: true },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");
            const userId = request.auth.uid;
            const { eventId, tierId, quantity, attendeeDetails } = request.data;

            if (!eventId || !tierId) throw new Error("Missing eventId or tierId");
            const qty = Number(quantity) || 1;

            const eventDoc = await firestore.collection("events").doc(eventId).get();
            if (!eventDoc.exists) throw new Error("Event not found");
            const eventData = eventDoc.data()!;

            if (eventData.status !== "published" && eventData.status !== "Active") {
                throw new Error("This event is pending admin review and is not currently accepting registrations.");
            }

            const tier = (eventData.ticketTiers || []).find((t: any) => t.id === tierId);
            if (!tier) throw new Error("Ticket tier not found");
            if (Number(tier.price) > 0) throw new Error("This tier is not free. Payment required.");
            if ((tier.remainingStock || 0) < qty) throw new Error("No tickets remaining in this tier");

            const userDoc = await firestore.collection("users").doc(userId).get();
            const userData = userDoc.data() || {};
            const buyerName = userData.firstName
                ? `${userData.firstName} ${userData.lastName || ""}`.trim()
                : userData.userName || attendeeDetails?.name || "Guest";

            const orderId = `EVO_FREE_${Date.now()}_${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

            await firestore.runTransaction(async (transaction) => {
                const freshDoc = await transaction.get(firestore.collection("events").doc(eventId));
                const freshData = freshDoc.data()!;
                const updatedTiers = (freshData.ticketTiers || []).map((t: any) => {
                    if (t.id === tierId) {
                        return {
                            ...t,
                            remainingStock: Math.max(0, (t.remainingStock || 0) - qty),
                        };
                    }
                    return t;
                });

                transaction.update(firestore.collection("events").doc(eventId), {
                    ticketTiers: updatedTiers,
                    totalTicketsSold: admin.firestore.FieldValue.increment(qty),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                // Create Order
                const orderRef = firestore.collection("eventOrders").doc(orderId);
                transaction.set(orderRef, {
                    id: orderId,
                    userId,
                    userName: buyerName,
                    userEmail: userData.email || attendeeDetails?.email || "",
                    userPhone: userData.phone || attendeeDetails?.phone || "",
                    eventId,
                    eventTitle: eventData.title || eventData.eventName || "Event",
                    eventBannerUrl: eventData.bannerUrl || eventData.eventBannerUrl || "",
                    eventStartDateTime: eventData.startDateTime || "",
                    venueDisplay: eventData.venueName || eventData.venueAddress || (eventData.eventType === "virtual" ? "Virtual Event" : "Venue TBA"),
                    providerId: eventData.providerId || eventData.userId || "",
                    items: [{
                        tierId: tier.id,
                        tierName: tier.name,
                        unitPrice: 0,
                        quantity: qty,
                        subtotal: 0,
                    }],
                    totalQuantity: qty,
                    subtotal: 0,
                    platformFee: 0,
                    vat: 0,
                    grandTotal: 0,
                    paymentStatus: "free",
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                // Create Ticket Passes
                for (let i = 0; i < qty; i++) {
                    const ticketId = `TKT_${orderId}_${i + 1}`;
                    const ticketCode = `FREE-${eventId.substring(0, 4).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
                    const qrPayload = JSON.stringify({
                        ticketId,
                        ticketCode,
                        eventId,
                        tierId: tier.id,
                        userId,
                    });

                    const ticketRef = firestore.collection("eventTickets").doc(ticketId);
                    transaction.set(ticketRef, {
                        id: ticketId,
                        orderId,
                        eventId,
                        eventTitle: eventData.title || eventData.eventName || "Event",
                        eventBannerUrl: eventData.bannerUrl || eventData.eventBannerUrl || "",
                        eventStartDateTime: eventData.startDateTime || "",
                        venueDisplay: eventData.venueName || eventData.venueAddress || (eventData.eventType === "virtual" ? "Virtual Event" : "Venue TBA"),
                        providerId: eventData.providerId || eventData.userId || "",
                        userId,
                        attendeeName: attendeeDetails?.name || buyerName,
                        attendeeEmail: attendeeDetails?.email || userData.email || "",
                        attendeePhone: attendeeDetails?.phone || userData.phone || "",
                        tierId: tier.id,
                        tierName: tier.name,
                        pricePaid: 0,
                        ticketCode,
                        qrPayload,
                        status: "valid",
                        createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    });

                    const attendeeRef = firestore.collection("events").doc(eventId).collection("attendees").doc(ticketId);
                    transaction.set(attendeeRef, {
                        ticketId,
                        orderId,
                        buyerName,
                        attendeeName: attendeeDetails?.name || buyerName,
                        email: userData.email || attendeeDetails?.email || "",
                        tierName: tier.name,
                        amount: 0,
                        quantity: 1,
                        status: "valid",
                        checkedIn: false,
                        createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    });
                }
            });

            return {
                success: true,
                message: "Free ticket claimed successfully",
                orderId,
                eventId,
            };
        } catch (error: any) {
            logger.error("❌ claimFreeTicket error:", error);
            throw new Error(error.message || "Failed to claim free ticket");
        }
    }
);

export const validateAndCheckInTicket = onCall(
    { region: "us-central1", cors: true },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");
            const providerUid = request.auth.uid;
            const { eventId, scannedCode } = request.data;

            if (!eventId || !scannedCode) throw new Error("Missing eventId or scannedCode");

            // Verify provider owns this event or is admin
            const eventDoc = await firestore.collection("events").doc(eventId).get();
            if (!eventDoc.exists) throw new Error("Event not found");
            const eventData = eventDoc.data()!;
            const isAuthorized = eventData.providerId === providerUid || eventData.userId === providerUid || providerUid === ADMIN_UID;
            if (!isAuthorized) throw new Error("You are not authorized to check in guests for this event");

            // Attempt to parse if JSON or match by ticketCode / ticketId
            let searchTicketCode = scannedCode.trim();
            let searchTicketId = scannedCode.trim();

            try {
                const parsed = JSON.parse(scannedCode);
                if (parsed.ticketCode) searchTicketCode = parsed.ticketCode;
                if (parsed.ticketId) searchTicketId = parsed.ticketId;
            } catch (_) {}

            let ticketSnap = await firestore.collection("eventTickets").doc(searchTicketId).get();
            if (!ticketSnap.exists) {
                const codeQuery = await firestore.collection("eventTickets")
                    .where("ticketCode", "==", searchTicketCode)
                    .limit(1)
                    .get();
                if (!codeQuery.empty) {
                    ticketSnap = codeQuery.docs[0];
                }
            }

            if (!ticketSnap.exists) {
                return {
                    success: false,
                    resultCode: "INVALID_TICKET",
                    message: "Invalid Ticket: No matching record found in database.",
                };
            }

            const ticketData = ticketSnap.data()!;

            // Verify ticket belongs to this event
            if (ticketData.eventId !== eventId) {
                return {
                    success: false,
                    resultCode: "WRONG_EVENT",
                    message: "Invalid Ticket: This ticket is for a different event.",
                    ticket: {
                        attendeeName: ticketData.attendeeName,
                        eventTitle: ticketData.eventTitle,
                    },
                };
            }

            // Check if already checked in
            if (ticketData.status === "checked_in") {
                return {
                    success: false,
                    resultCode: "ALREADY_CHECKED_IN",
                    message: "Duplicate scan! Guest already checked in.",
                    ticket: {
                        attendeeName: ticketData.attendeeName,
                        tierName: ticketData.tierName,
                        checkedInAt: ticketData.checkedInAt,
                    },
                };
            }

            if (ticketData.status === "cancelled" || ticketData.status === "refunded") {
                return {
                    success: false,
                    resultCode: "CANCELLED",
                    message: `Entry Denied: Ticket has been ${ticketData.status}.`,
                    ticket: {
                        attendeeName: ticketData.attendeeName,
                    },
                };
            }

            // Mark checked in
            const checkedInAt = admin.firestore.FieldValue.serverTimestamp();
            await ticketSnap.ref.update({
                status: "checked_in",
                checkedInAt,
                checkedInBy: providerUid,
            });

            // Also update attendee subcollection record if present
            await firestore.collection("events").doc(eventId).collection("attendees").doc(ticketSnap.id).update({
                status: "checked_in",
                checkedIn: true,
                checkedInAt,
            }).catch(() => {});

            return {
                success: true,
                resultCode: "VALID",
                message: `Check-in successful! Welcome, ${ticketData.attendeeName}.`,
                ticket: {
                    id: ticketSnap.id,
                    attendeeName: ticketData.attendeeName,
                    tierName: ticketData.tierName,
                    pricePaid: ticketData.pricePaid,
                },
            };
        } catch (error: any) {
            logger.error("❌ validateAndCheckInTicket error:", error);
            throw new Error(error.message || "Failed to validate check-in");
        }
    }
);

// =============================================================================
// 💰 WALLET SYSTEM & FINANCIAL LEDGER FUNCTIONS
// =============================================================================

/**
 * Fallback list of top Nigerian commercial banks and fintech institutions.
 * Used when Paystack API is unavailable or rate-limited.
 */
const DEFAULT_NIGERIAN_BANKS = [
    { name: "Access Bank", code: "044", slug: "access-bank", id: 1 },
    { name: "Guaranty Trust Bank (GTBank)", code: "058", slug: "guaranty-trust-bank", id: 9 },
    { name: "Zenith Bank", code: "057", slug: "zenith-bank", id: 21 },
    { name: "First Bank of Nigeria", code: "011", slug: "first-bank-of-nigeria", id: 8 },
    { name: "United Bank For Africa (UBA)", code: "033", slug: "united-bank-for-africa", id: 19 },
    { name: "Kuda Bank", code: "50211", slug: "kuda-bank", id: 43 },
    { name: "OPay Digital Services (Paycom)", code: "999992", slug: "paycom", id: 295 },
    { name: "Palmpay", code: "999991", slug: "palmpay", id: 294 },
    { name: "Moniepoint MFB", code: "50515", slug: "moniepoint-mfb-ng", id: 494 },
    { name: "Stanbic IBTC Bank", code: "221", slug: "stanbic-ibtc-bank", id: 17 },
    { name: "Fidelity Bank", code: "070", slug: "fidelity-bank", id: 6 },
    { name: "First City Monument Bank (FCMB)", code: "214", slug: "first-city-monument-bank", id: 7 },
    { name: "Sterling Bank", code: "232", slug: "sterling-bank", id: 18 },
    { name: "Union Bank of Nigeria", code: "032", slug: "union-bank-of-nigeria", id: 20 },
    { name: "Wema Bank", code: "035", slug: "wema-bank", id: 22 },
    { name: "Polaris Bank", code: "076", slug: "polaris-bank", id: 14 },
    { name: "Jaiz Bank", code: "301", slug: "jaiz-bank", id: 11 },
    { name: "Taj Bank", code: "302", slug: "taj-bank", id: 177 },
    { name: "Ecobank Nigeria", code: "050", slug: "ecobank-nigeria", id: 5 },
    { name: "Keystone Bank", code: "082", slug: "keystone-bank", id: 13 },
    { name: "Providus Bank", code: "101", slug: "providus-bank", id: 15 },
    { name: "Titan Trust Bank", code: "102", slug: "titan-trust-bank", id: 73 },
    { name: "Rubies MFB", code: "125", slug: "rubies-mfb", id: 69 },
    { name: "VFD Microfinance Bank", code: "566", slug: "vfd", id: 71 },
];

let cachedBanks: any[] | null = null;
let lastBanksFetchTime = 0;

/**
 * Check if the caller has admin rights.
 */
async function verifyAdminAuth(request: any): Promise<boolean> {
    if (!request.auth) return false;
    const uid = request.auth.uid;
    if (uid === ADMIN_UID || request.auth.token?.admin === true) return true;
    try {
        const adminDoc = await firestore.collection("admins").doc(uid).get();
        return adminDoc.exists;
    } catch {
        return false;
    }
}

/**
 * Fetch official list of Nigerian Banks from Paystack with in-memory caching.
 */
export const getNigerianBanks = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true },
    async () => {
        try {
            const now = Date.now();
            if (cachedBanks && now - lastBanksFetchTime < 24 * 60 * 60 * 1000) {
                return { success: true, banks: cachedBanks };
            }

            const paystackSecret = process.env.PAYSTACK_SECRET_KEY || "";
            if (!paystackSecret) {
                return { success: true, banks: DEFAULT_NIGERIAN_BANKS };
            }

            const response = await axios.get("https://api.paystack.co/bank?country=nigeria&perPage=100", {
                headers: { Authorization: `Bearer ${paystackSecret}` },
                timeout: 10000,
            });

            if (response.data?.status && Array.isArray(response.data?.data)) {
                cachedBanks = response.data.data.map((b: any) => ({
                    name: b.name,
                    code: b.code,
                    slug: b.slug,
                    id: b.id,
                }));
                lastBanksFetchTime = now;
                return { success: true, banks: cachedBanks };
            }

            return { success: true, banks: DEFAULT_NIGERIAN_BANKS };
        } catch (error) {
            logger.warn("⚠️ getNigerianBanks API call failed, using default list:", error);
            return { success: true, banks: DEFAULT_NIGERIAN_BANKS };
        }
    }
);

/**
 * Verify and resolve a 10-digit Nigerian bank account number with Paystack.
 */
export const resolveBankAccount = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

        const { accountNumber, bankCode } = request.data || {};
        if (!accountNumber || !bankCode) {
            throw new HttpsError("invalid-argument", "Missing accountNumber or bankCode");
        }

        const cleanedAccount = String(accountNumber).trim();
        const cleanedBankCode = String(bankCode).trim();

        if (cleanedAccount.length !== 10 || !/^\d+$/.test(cleanedAccount)) {
            throw new HttpsError("invalid-argument", "Invalid account number. Must be 10 digits.");
        }

        const paystackSecret = process.env.PAYSTACK_SECRET_KEY || "";
        if (!paystackSecret) {
            throw new HttpsError("failed-precondition", "Paystack secret key is not configured");
        }

        try {
            const url = `https://api.paystack.co/bank/resolve?account_number=${cleanedAccount}&bank_code=${cleanedBankCode}`;
            const response = await axios.get(url, {
                headers: { Authorization: `Bearer ${paystackSecret}` },
                timeout: 10000,
            });

            if (response.data?.status && response.data?.data) {
                const data = response.data.data;
                return {
                    success: true,
                    accountName: data.account_name,
                    accountNumber: data.account_number,
                    bankId: data.bank_id,
                };
            }

            throw new Error(response.data?.message || "Could not resolve account details");
        } catch (error: any) {
            const msg = error.response?.data?.message || error.message || "Failed to resolve bank account";
            logger.error("❌ resolveBankAccount error:", msg);
            throw new HttpsError("invalid-argument", msg);
        }
    }
);

/**
 * Initialize a Wallet Top-up payment via Paystack.
 */
export const initializeWalletTopUp = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

        const userId = request.auth.uid;
        const { amount, origin } = request.data || {};
        const parsedAmount = Number(amount);

        if (!parsedAmount || isNaN(parsedAmount) || parsedAmount < 100) {
            throw new HttpsError("invalid-argument", "Minimum top up amount is ₦100");
        }

        const userDoc = await firestore.collection("users").doc(userId).get();
        const userData = userDoc.data() || {};
        const userEmail = userData.email || request.auth.token?.email || "";

        if (!userEmail) {
            throw new HttpsError("failed-precondition", "User email is required for payment initialization");
        }

        const paystackSecret = process.env.PAYSTACK_SECRET_KEY || "";
        if (!paystackSecret) {
            throw new HttpsError("failed-precondition", "Paystack secret key is not configured");
        }

        const reference = `topup_${userId}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const callbackUrl = resolveCallbackUrl(origin);

        try {
            const response = await axios.post(
                "https://api.paystack.co/transaction/initialize",
                {
                    email: userEmail,
                    amount: Math.round(parsedAmount * 100), // in kobo
                    reference,
                    callback_url: callbackUrl,
                    metadata: {
                        userId,
                        type: "wallet_topup",
                        amount: parsedAmount,
                        userName: `${userData.firstName || ""} ${userData.lastName || ""}`.trim() || userData.userName || "User",
                    },
                    channels: ["card", "bank", "ussd", "qr", "mobile_money", "bank_transfer"],
                },
                {
                    headers: {
                        Authorization: `Bearer ${paystackSecret}`,
                        "Content-Type": "application/json",
                    },
                }
            );

            if (response.data?.status && response.data?.data?.authorization_url) {
                await firestore.collection("payments").doc(reference).set({
                    reference,
                    userId,
                    amount: parsedAmount,
                    type: "wallet_topup",
                    paymentType: "wallet_topup",
                    status: "pending",
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                return {
                    success: true,
                    authorization_url: response.data.data.authorization_url,
                    reference,
                };
            }

            throw new Error(response.data?.message || "Failed to initialize wallet top-up");
        } catch (error: any) {
            logger.error("❌ initializeWalletTopUp error:", error);
            throw new HttpsError("internal", error.response?.data?.message || error.message || "Failed to initialize top up");
        }
    }
);

/**
 * Verify Wallet Top-up with Paystack and credit the user/provider wallet.
 */
export const verifyWalletTopUp = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

        const { reference } = request.data || {};
        if (!reference) throw new HttpsError("invalid-argument", "Payment reference is required");

        const paystackSecret = process.env.PAYSTACK_SECRET_KEY || "";
        if (!paystackSecret) throw new HttpsError("failed-precondition", "Paystack key missing");

        try {
            const verifyRes = await axios.get(`https://api.paystack.co/transaction/verify/${reference}`, {
                headers: { Authorization: `Bearer ${paystackSecret}` },
            });

            if (!verifyRes.data?.status || verifyRes.data?.data?.status !== "success") {
                throw new Error("Payment verification failed or transaction was not successful");
            }

            const paystackData = verifyRes.data.data;
            const amountInNaira = Math.round(paystackData.amount / 100);
            const userId = paystackData.metadata?.userId || request.auth.uid;

            const paymentRef = firestore.collection("payments").doc(reference);
            const walletRef = firestore.collection("wallets").doc(userId);
            const txRef = walletRef.collection("transactions").doc(reference);

            let newBalance = 0;

            await firestore.runTransaction(async (t) => {
                const payDoc = await t.get(paymentRef);
                if (payDoc.exists && payDoc.data()?.status === "success") {
                    // Already processed idempotently
                    const wSnap = await t.get(walletRef);
                    newBalance = Number(wSnap.data()?.balance) || 0;
                    return;
                }

                const walletSnap = await t.get(walletRef);
                const currentBalance = Number(walletSnap.data()?.balance) || 0;
                newBalance = currentBalance + amountInNaira;

                if (!walletSnap.exists) {
                    t.set(walletRef, {
                        userId,
                        balance: newBalance,
                        pendingBalance: 0,
                        totalEarnings: 0,
                        totalSpending: 0,
                        totalWithdrawn: 0,
                        currency: "NGN",
                        createdAt: admin.firestore.FieldValue.serverTimestamp(),
                        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                    });
                } else {
                    t.update(walletRef, {
                        balance: newBalance,
                        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                    });
                }

                t.set(txRef, {
                    id: reference,
                    userId,
                    type: "top_up",
                    direction: "credit",
                    amount: amountInNaira,
                    balanceBefore: currentBalance,
                    balanceAfter: newBalance,
                    currency: "NGN",
                    status: "completed",
                    title: "Wallet Top-up",
                    description: `Funded ₦${amountInNaira.toLocaleString()} via Paystack`,
                    reference,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                t.set(
                    paymentRef,
                    {
                        status: "success",
                        verifiedAt: admin.firestore.FieldValue.serverTimestamp(),
                        paystackResponse: paystackData,
                        userId,
                        amount: amountInNaira,
                    },
                    { merge: true }
                );
            });

            logger.log(`💰 Wallet Top-Up verified for user ${userId}: +₦${amountInNaira} (new balance: ₦${newBalance})`);

            return {
                success: true,
                message: "Wallet topped up successfully",
                amount: amountInNaira,
                balance: newBalance,
            };
        } catch (error: any) {
            logger.error("❌ verifyWalletTopUp error:", error);
            throw new HttpsError("internal", error.message || "Failed to verify wallet top-up");
        }
    }
);

/**
 * Request a withdrawal from wallet to verified Nigerian bank account.
 */
export const requestWithdrawal = onCall(
    { region: "us-central1", cors: true },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

        const userId = request.auth.uid;
        const { amount, bankDetails } = request.data || {};
        const parsedAmount = Number(amount);

        if (!parsedAmount || isNaN(parsedAmount) || parsedAmount < 1000) {
            throw new HttpsError("invalid-argument", "Minimum withdrawal amount is ₦1,000");
        }

        if (
            !bankDetails ||
            !bankDetails.bankName ||
            !bankDetails.bankCode ||
            !bankDetails.accountNumber ||
            !bankDetails.accountName
        ) {
            throw new HttpsError("invalid-argument", "Complete bank account details are required");
        }

        const userDoc = await firestore.collection("users").doc(userId).get();
        const userData = userDoc.data() || {};
        const userName = `${userData.firstName || ""} ${userData.lastName || ""}`.trim() || userData.userName || "User";
        const userEmail = userData.email || "";
        const userRole = userData.role || "provider";

        const withdrawalId = `wth_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const walletRef = firestore.collection("wallets").doc(userId);
        const topWithdrawalRef = firestore.collection("withdrawals").doc(withdrawalId);
        const userWithdrawalRef = walletRef.collection("withdrawal").doc(withdrawalId);
        const txRef = walletRef.collection("transactions").doc(withdrawalId);

        let remainingBalance = 0;

        try {
            await firestore.runTransaction(async (t) => {
                const walletSnap = await t.get(walletRef);
                if (!walletSnap.exists) {
                    throw new Error("Wallet not found. Please contact support.");
                }

                const currentBalance = Number(walletSnap.data()?.balance) || 0;
                const currentPending = Number(walletSnap.data()?.pendingBalance) || 0;

                if (currentBalance < parsedAmount) {
                    throw new Error(`Insufficient wallet balance. Available: ₦${currentBalance.toLocaleString()}`);
                }

                remainingBalance = currentBalance - parsedAmount;
                const newPending = currentPending + parsedAmount;

                t.update(walletRef, {
                    balance: remainingBalance,
                    pendingBalance: newPending,
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                const withdrawalRecord = {
                    id: withdrawalId,
                    userId,
                    userRole,
                    userName,
                    userEmail,
                    amount: parsedAmount,
                    bankDetails: {
                        bankName: bankDetails.bankName,
                        bankCode: bankDetails.bankCode,
                        accountNumber: bankDetails.accountNumber,
                        accountName: bankDetails.accountName,
                    },
                    status: "pending",
                    reference: withdrawalId,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                };

                t.set(topWithdrawalRef, withdrawalRecord);
                t.set(userWithdrawalRef, withdrawalRecord);

                t.set(txRef, {
                    id: withdrawalId,
                    userId,
                    type: "withdrawal",
                    direction: "debit",
                    amount: parsedAmount,
                    balanceBefore: currentBalance,
                    balanceAfter: remainingBalance,
                    currency: "NGN",
                    status: "pending",
                    title: "Withdrawal Request",
                    description: `Transfer to ${bankDetails.bankName} (${bankDetails.accountNumber})`,
                    reference: withdrawalId,
                    metadata: { bankDetails },
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            });

            logger.log(`🏧 Withdrawal requested: ${withdrawalId} for ₦${parsedAmount} by ${userId}`);

            return {
                success: true,
                withdrawalId,
                amount: parsedAmount,
                remainingBalance,
                message: "Withdrawal request submitted successfully and is pending admin payout.",
            };
        } catch (error: any) {
            logger.error("❌ requestWithdrawal error:", error);
            throw new HttpsError("invalid-argument", error.message || "Failed to process withdrawal request");
        }
    }
);

/**
 * Admin action to approve a pending withdrawal request.
 */
export const approveWithdrawal = onCall(
    { region: "us-central1", cors: true },
    async (request) => {
        const isAdmin = await verifyAdminAuth(request);
        if (!isAdmin) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");

        const { withdrawalId, adminNotes } = request.data || {};
        if (!withdrawalId) throw new HttpsError("invalid-argument", "withdrawalId is required");

        const withdrawalRef = firestore.collection("withdrawals").doc(withdrawalId);

        try {
            await firestore.runTransaction(async (t) => {
                const wSnap = await t.get(withdrawalRef);
                if (!wSnap.exists) throw new Error("Withdrawal request not found");

                const wData = wSnap.data()!;
                if (wData.status !== "pending") {
                    throw new Error(`Cannot approve withdrawal in status '${wData.status}'. Must be 'pending'.`);
                }

                const userId = wData.userId;
                const amount = Number(wData.amount) || 0;
                const walletRef = firestore.collection("wallets").doc(userId);
                const userWithdrawalRef = walletRef.collection("withdrawal").doc(withdrawalId);
                const txRef = walletRef.collection("transactions").doc(withdrawalId);

                const walletSnap = await t.get(walletRef);
                const pendingBal = Number(walletSnap.data()?.pendingBalance) || 0;
                const totalWithdrawn = Number(walletSnap.data()?.totalWithdrawn) || 0;

                t.update(walletRef, {
                    pendingBalance: Math.max(0, pendingBal - amount),
                    totalWithdrawn: totalWithdrawn + amount,
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                const updates = {
                    status: "completed",
                    adminNotes: adminNotes || "",
                    approvedBy: request.auth?.uid,
                    approvedAt: admin.firestore.FieldValue.serverTimestamp(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                };

                t.update(withdrawalRef, updates);
                t.update(userWithdrawalRef, updates);
                t.update(txRef, {
                    status: "completed",
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            });

            logger.log(`✅ Withdrawal ${withdrawalId} approved by admin`);
            return { success: true, message: "Withdrawal approved successfully" };
        } catch (error: any) {
            logger.error("❌ approveWithdrawal error:", error);
            throw new HttpsError("invalid-argument", error.message || "Failed to approve withdrawal");
        }
    }
);

/**
 * Admin action to reject a pending withdrawal request and refund funds to wallet.
 */
export const rejectWithdrawal = onCall(
    { region: "us-central1", cors: true },
    async (request) => {
        const isAdmin = await verifyAdminAuth(request);
        if (!isAdmin) throw new HttpsError("permission-denied", "Unauthorized: Admin privileges required");

        const { withdrawalId, reason } = request.data || {};
        if (!withdrawalId) throw new HttpsError("invalid-argument", "withdrawalId is required");

        const withdrawalRef = firestore.collection("withdrawals").doc(withdrawalId);

        try {
            await firestore.runTransaction(async (t) => {
                const wSnap = await t.get(withdrawalRef);
                if (!wSnap.exists) throw new Error("Withdrawal request not found");

                const wData = wSnap.data()!;
                if (wData.status !== "pending") {
                    throw new Error(`Cannot reject withdrawal in status '${wData.status}'. Must be 'pending'.`);
                }

                const userId = wData.userId;
                const amount = Number(wData.amount) || 0;
                const walletRef = firestore.collection("wallets").doc(userId);
                const userWithdrawalRef = walletRef.collection("withdrawal").doc(withdrawalId);
                const txRef = walletRef.collection("transactions").doc(withdrawalId);

                const walletSnap = await t.get(walletRef);
                const currentBal = Number(walletSnap.data()?.balance) || 0;
                const pendingBal = Number(walletSnap.data()?.pendingBalance) || 0;

                // Refund the amount back to liquid balance
                t.update(walletRef, {
                    balance: currentBal + amount,
                    pendingBalance: Math.max(0, pendingBal - amount),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                const updates = {
                    status: "rejected",
                    rejectionReason: reason || "Declined by administrator",
                    rejectedBy: request.auth?.uid,
                    rejectedAt: admin.firestore.FieldValue.serverTimestamp(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                };

                t.update(withdrawalRef, updates);
                t.update(userWithdrawalRef, updates);
                t.update(txRef, {
                    status: "cancelled",
                    rejectionReason: reason || "",
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            });

            logger.log(`🚫 Withdrawal ${withdrawalId} rejected by admin. Funds refunded.`);
            return { success: true, message: "Withdrawal rejected and funds refunded to user wallet" };
        } catch (error: any) {
            logger.error("❌ rejectWithdrawal error:", error);
            throw new HttpsError("invalid-argument", error.message || "Failed to reject withdrawal");
        }
    }
);

/**
 * Universal Frictionless Checkout: Pay with EasyBuka Wallet.
 * Supports services, courses, event tickets, and consultations.
 */
export const payWithWallet = onCall(
    { region: "us-central1", cors: true },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

        const userId = request.auth.uid;
        const { paymentType, targetId } = request.data || {};

        if (!paymentType || !targetId) {
            throw new HttpsError("invalid-argument", "Missing paymentType or targetId");
        }

        const walletRef = firestore.collection("wallets").doc(userId);

        if (paymentType === "service") {
            const requestId = targetId;
            const requestRef = firestore.collection("serviceRequests").doc(requestId);
            const requestDoc = await requestRef.get();
            if (!requestDoc.exists) throw new HttpsError("not-found", "Service request not found");

            const requestData = requestDoc.data()!;
            if (requestData.userId !== userId) {
                throw new HttpsError("permission-denied", "Unauthorized: you do not own this service request");
            }
            if (requestData.status !== "accepted") {
                throw new HttpsError("failed-precondition", `Cannot pay for request in status '${requestData.status}'`);
            }

            // Pricing logic matching client payment summary & Paystack checkout
            const servicesList: any[] = Array.isArray(requestData.services) && requestData.services.length > 0
                ? requestData.services
                : (requestData.services ? [requestData.services] : []);
            const servicesSubtotal = servicesList.reduce((acc: number, s: any) => acc + (Number(s?.price) || 0), 0) || Number(requestData.totalAmount) || 0;
            const distance = Number(requestData.acceptedByDistance) || 0;
            const transportFee = 1000 + Math.round(distance * 50);
            const subtotal = servicesSubtotal + transportFee;
            const vatAmount = Math.round(subtotal * 0.075);
            const finalTotal = subtotal + vatAmount;
            const platformCommission = Math.round(servicesSubtotal * 0.15) + vatAmount;
            const providerPayout = Math.round(servicesSubtotal * 0.85) + transportFee;

            const startOtp = generateStartOtp();

            const orderRef = firestore.collection("orders").doc();
            const orderId = orderRef.id;
            const firstService = servicesList[0] || {};
            const serviceObject = {
                serviceName: firstService.serviceName || "",
                subcategoryName: firstService.subcategoryName || "",
                subServiceName: firstService.subServiceName || "",
                price: firstService.price || requestData.totalAmount || 0,
                duration: firstService.duration || "",
                serviceId: firstService.serviceId || "",
                subcategoryId: firstService.subcategoryId || "",
                subServiceId: firstService.subServiceId || "",
            };
            const dueDateTime = parseServiceDateTime(requestData.preferredDate, requestData.preferredTime);

            await firestore.runTransaction(async (t) => {
                const wSnap = await t.get(walletRef);
                const currentBal = Number(wSnap.data()?.balance) || 0;
                const totalSpending = Number(wSnap.data()?.totalSpending) || 0;

                if (currentBal < finalTotal) {
                    throw new Error(`Insufficient wallet balance. Required: ₦${finalTotal.toLocaleString()}, Available: ₦${currentBal.toLocaleString()}`);
                }

                const newBal = currentBal - finalTotal;
                t.update(walletRef, {
                    balance: newBal,
                    totalSpending: totalSpending + finalTotal,
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                const txRef = walletRef.collection("transactions").doc();
                t.set(txRef, {
                    id: txRef.id,
                    userId,
                    orderId,
                    type: "service_payment",
                    direction: "debit",
                    amount: finalTotal,
                    balanceBefore: currentBal,
                    balanceAfter: newBal,
                    currency: "NGN",
                    status: "completed",
                    title: `Service Payment: ${serviceObject.subServiceName || serviceObject.serviceName || "Service"}`,
                    description: `Paid with Projob Wallet for booking ${requestId}`,
                    reference: `wal_svc_${orderId}`,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                t.update(requestRef, {
                    status: "confirmed",
                    paymentStatus: "paid",
                    paymentMethod: "wallet",
                    paymentReference: `wal_svc_${orderId}`,
                    paymentCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                if (requestData.acceptedBy) {
                    const incomingRef = firestore.collection("users").doc(requestData.acceptedBy).collection("incomingBookings").doc(requestId);
                    t.update(incomingRef, {
                        status: "confirmed",
                        paymentStatus: "paid",
                        paymentMethod: "wallet",
                        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                    });
                }

                t.set(orderRef, {
                    bookingId: requestId,
                    trackOrderId: orderId,
                    orderType: "service",
                    orderStatus: "confirmed",
                    paymentStatus: "paid",
                    paymentMethod: "wallet",
                    services: servicesList,
                    service: serviceObject,
                    pricing: {
                        servicesSubtotal,
                        transportFee,
                        vatAmount,
                        grossTotal: finalTotal,
                        platformCommissionRate: 0.15,
                        platformCommissionAmount: platformCommission,
                        providerServiceEarnings: Math.round(servicesSubtotal * 0.85),
                        providerTransportEarnings: transportFee,
                        providerTotalPayout: providerPayout,
                    },
                    startOtpVerified: false,
                    duration: firstService.duration || "",
                    totalAmount: finalTotal,
                    dueDate: dueDateTime ? admin.firestore.Timestamp.fromDate(dueDateTime) : null,
                    preferredDate: requestData.preferredDate || null,
                    preferredTime: requestData.preferredTime || null,
                    userId: requestData.userId,
                    userName: requestData.userName || "",
                    userPhone: requestData.userPhone || "",
                    userEmail: requestData.userEmail || "",
                    userProfileImage: requestData.userProfileImage || "",
                    providerId: requestData.acceptedBy || "",
                    providerName: requestData.acceptedByName || "",
                    providerPhone: requestData.acceptedByPhone || "",
                    providerEmail: requestData.acceptedByEmail || "",
                    providerProfileImage: requestData.acceptedByProfileImage || "",
                    providerRating: requestData.acceptedByRating || 0,
                    location: requestData.userAddress || "",
                    userLocation: requestData.userLocation || null,
                    paymentReference: `wal_svc_${orderId}`,
                    additionalNotes: requestData.additionalNotes || "",
                    rating: null,
                    review: null,
                    statusHistory: {
                        confirmed: admin.firestore.FieldValue.serverTimestamp(),
                    },
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                // Doorstep code lives in its own collection, readable only by the
                // customer (see firestore.rules) — the order doc itself is readable
                // by the assigned provider too, so the code can't live there.
                const orderSecretRef = firestore.collection("orderSecrets").doc(orderId);
                t.set(orderSecretRef, {
                    startOtp,
                    startOtpExpiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + START_OTP_TTL_MS),
                    startOtpAttempts: 0,
                    userId: requestData.userId,
                });
            });

            logger.log(`✅ Paid service ${requestId} with wallet. Created order: ${orderId}`);
            return { success: true, orderId, trackOrderId: orderId };
        }

        if (paymentType === "course") {
            const courseId = targetId;
            const courseDoc = await firestore.collection("courses").doc(courseId).get();
            if (!courseDoc.exists) throw new HttpsError("not-found", "Course not found");

            const courseData = courseDoc.data()!;
            const coursePrice = Number(courseData.price) || 0;
            const providerId = courseData.providerId || "";
            const enrollmentRef = firestore.collection("courseEnrollments").doc();
            const enrollmentId = enrollmentRef.id;
            const bookingRef = firestore.collection("orders").doc();

            const userDoc = await firestore.collection("users").doc(userId).get();
            const userData = userDoc.data() || {};
            const studentName = userData.firstName
                ? `${userData.firstName} ${userData.lastName || ""}`.trim()
                : userData.userName || "Learner";

            await firestore.runTransaction(async (t) => {
                const wSnap = await t.get(walletRef);
                const currentBal = Number(wSnap.data()?.balance) || 0;
                const totalSpending = Number(wSnap.data()?.totalSpending) || 0;

                if (currentBal < coursePrice) {
                    throw new Error(`Insufficient wallet balance. Required: ₦${coursePrice.toLocaleString()}, Available: ₦${currentBal.toLocaleString()}`);
                }

                const newBal = currentBal - coursePrice;
                t.update(walletRef, {
                    balance: newBal,
                    totalSpending: totalSpending + coursePrice,
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                const txRef = walletRef.collection("transactions").doc();
                t.set(txRef, {
                    id: txRef.id,
                    userId,
                    orderId: bookingRef.id,
                    type: "course_payment",
                    direction: "debit",
                    amount: coursePrice,
                    balanceBefore: currentBal,
                    balanceAfter: newBal,
                    currency: "NGN",
                    status: "completed",
                    title: `Course Enrollment: ${courseData.title || "Course"}`,
                    description: `Enrolled in course using Projob Wallet`,
                    reference: `wal_crs_${bookingRef.id}`,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                t.set(enrollmentRef, {
                    id: enrollmentId,
                    userId,
                    userName: studentName,
                    userEmail: userData.email || "",
                    courseId,
                    courseTitle: courseData.title || "",
                    providerId,
                    paymentStatus: "paid",
                    paymentMethod: "wallet",
                    paymentReference: `wal_crs_${bookingRef.id}`,
                    amountPaid: coursePrice,
                    enrolledAt: admin.firestore.FieldValue.serverTimestamp(),
                    progress: {
                        completedLessonIds: [],
                        currentModuleId: "",
                        currentLessonId: "",
                        lastPlaybackPositionSeconds: 0,
                        inVideoAnswers: {},
                        completionPercentage: 0,
                        isCourseCompleted: false,
                    },
                    examSchedule: { status: "not_scheduled" },
                    examAttempts: [],
                    passed: false,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                t.set(bookingRef, {
                    bookingId: enrollmentId,
                    trackOrderId: bookingRef.id,
                    orderType: "course",
                    orderStatus: "confirmed",
                    paymentStatus: "paid",
                    paymentMethod: "wallet",
                    courseName: courseData.title || "",
                    totalAmount: coursePrice,
                    userId,
                    userName: studentName,
                    userEmail: userData.email || "",
                    providerId,
                    paymentReference: `wal_crs_${bookingRef.id}`,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });

                // Credit provider wallet (95% payout, 5% platform cut)
                if (providerId && coursePrice > 0) {
                    const providerWalletRef = firestore.collection("wallets").doc(providerId);
                    const pSnap = await t.get(providerWalletRef);
                    const providerPayout = Math.round(coursePrice * 0.95);
                    const pCurBal = Number(pSnap.data()?.balance) || 0;
                    const pCurEarn = Number(pSnap.data()?.totalEarnings) || 0;

                    if (!pSnap.exists) {
                        t.set(providerWalletRef, {
                            userId: providerId,
                            balance: providerPayout,
                            pendingBalance: 0,
                            totalEarnings: providerPayout,
                            totalSpending: 0,
                            totalWithdrawn: 0,
                            currency: "NGN",
                            createdAt: admin.firestore.FieldValue.serverTimestamp(),
                            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                        });
                    } else {
                        t.update(providerWalletRef, {
                            balance: pCurBal + providerPayout,
                            totalEarnings: pCurEarn + providerPayout,
                            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                        });
                    }

                    const pTxRef = providerWalletRef.collection("transactions").doc();
                    t.set(pTxRef, {
                        id: pTxRef.id,
                        orderId: bookingRef.id,
                        type: "course_payout",
                        direction: "credit",
                        amount: providerPayout,
                        balanceBefore: pCurBal,
                        balanceAfter: pCurBal + providerPayout,
                        currency: "NGN",
                        status: "completed",
                        title: `Course Sale: ${courseData.title || "Course"}`,
                        description: `Student enrollment earnings`,
                        createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    });
                }
            });

            return { success: true, enrollmentId, courseId };
        }

        throw new HttpsError("invalid-argument", `Unsupported wallet payment type '${paymentType}'`);
    }
);
