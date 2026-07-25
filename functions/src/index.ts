import * as admin from "firebase-admin";
import { setGlobalOptions } from "firebase-functions/v2/options";
import { onDocumentCreated, onDocumentUpdated } from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall } from "firebase-functions/https";
import axios from "axios";

// Cap max instances across every function. 2nd-gen functions reserve CPU on Cloud
// Run, and the region's "total allowable CPU" quota = sum of (maxInstances × cpu)
// over all functions. The default (high) cap × ~17 functions blew past the quota
// and broke deploys; 10 each keeps us well under it and is plenty for this scale.
setGlobalOptions({ maxInstances: 10 });

admin.initializeApp();

const firestore = admin.firestore();
firestore.settings({
    ignoreUndefinedProperties: true,
});


const DEMO_MODE = true;

// Maximum straight-line distance (km) a provider may be from the user and still
// be notified about a request. Providers farther than this are considered
// "not nearby" and are skipped.
const MAX_DISTANCE_KM = 10;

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

const TIMING = DEMO_MODE
    ? {
        PAYMENT_WARNING_AFTER_MS: 2 * 60 * 1000,
        PAYMENT_EXPIRY_AFTER_MS: 3 * 60 * 1000,
        PAYMENT_WARNING_TEXT: "1 minute",
        PROVIDER_REMINDER_BEFORE_MS: 5 * 60 * 1000,
        SCHEDULER_PAYMENT: "every 1 minutes",
        SCHEDULER_REMINDER: "every 2 minutes",
    }
    : {
        PAYMENT_WARNING_AFTER_MS: 20 * 60 * 1000,
        PAYMENT_EXPIRY_AFTER_MS: 30 * 60 * 1000,
        PAYMENT_WARNING_TEXT: "10 minutes",
        PROVIDER_REMINDER_BEFORE_MS: 30 * 60 * 1000,
        SCHEDULER_PAYMENT: "every 2 minutes",
        SCHEDULER_REMINDER: "every 15 minutes",
    };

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

function parseServiceDateTime(preferredDate: any, preferredTime: string): Date | null {
    try {
        let baseDate: Date;
        if (preferredDate?.toDate) {
            baseDate = preferredDate.toDate();
        } else if (typeof preferredDate === "string") {
            baseDate = new Date(preferredDate);
        } else {
            return null;
        }

        if (!preferredTime) return baseDate;

        const timeMatch = preferredTime.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
        if (!timeMatch) return baseDate;

        let hours = parseInt(timeMatch[1], 10);
        const minutes = parseInt(timeMatch[2], 10);
        const meridiem = timeMatch[3]?.toUpperCase();

        if (meridiem === "PM" && hours < 12) hours += 12;
        if (meridiem === "AM" && hours === 12) hours = 0;

        baseDate.setHours(hours, minutes, 0, 0);
        return baseDate;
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
const WAT_OFFSET = "+01:00"; // West Africa Time, fixed (no DST)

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
                    expiresAt: admin.firestore.Timestamp.fromDate(new Date(Date.now() + 30 * 60 * 1000)),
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
    { document: "users/{providerId}/incomingBookings/{requestId}", region: "us-central1" },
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
// FUNCTION 3: Auto-expire old incoming booking requests
// =============================================================================
export const autoExpireRequests = onSchedule(
    { schedule: "every 5 minutes", region: "us-central1", timeZone: "Africa/Lagos" },
    async () => {
        try {
            const now = admin.firestore.Timestamp.now();
            const expiredSnapshot = await firestore
                .collectionGroup("incomingBookings")
                .where("status", "==", "pending")
                .where("expiresAt", "<=", now)
                .get();

            const updates = expiredSnapshot.docs.map((doc) =>
                doc.ref.update({
                    status: "expired",
                    expiredReason: "Request timed out (30 minutes)",
                    expiredAt: admin.firestore.FieldValue.serverTimestamp(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                })
            );
            await Promise.all(updates);
        } catch (error) {
            logger.error("❌ autoExpireRequests error:", error);
            throw error;
        }
    }
);

// =============================================================================
// FUNCTION 4: Notify user if no provider accepts within timeout
// =============================================================================
export const notifyUserNoProviders = onDocumentUpdated(
    { document: "serviceRequests/{requestId}", region: "us-central1" },
    async (event) => {
        const beforeData = event.data?.before.data();
        const afterData = event.data?.after.data();
        if (!beforeData || !afterData || !event.data) return;

        const requestId = event.params.requestId;
        if (afterData.status !== "pending" || !afterData.notificationSentAt) return;
        if (afterData.noProvidersNotificationSent === true) return;

        try {
            const notificationTime = afterData.notificationSentAt.toDate();
            const tenMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
            if (notificationTime > tenMinutesAgo) return;

            const acceptedSnapshot = await firestore
                .collectionGroup("incomingBookings")
                .where("requestId", "==", requestId)
                .where("status", "==", "accepted")
                .limit(1)
                .get();

            if (!acceptedSnapshot.empty) return;

            const userDoc = await firestore.collection("users").doc(afterData.userId).get();
            const userData = userDoc.data();

            if (userData?.fcmToken) {
                await sendPushNotification(
                    afterData.userId, userData.fcmToken,
                    "⏰ No Provider Available",
                    "No providers are currently available for your request. Please try again later.",
                    { requestId, type: "no_providers_available", click_action: "OPEN_SERVICE_REQUEST" }
                );
            }

            await event.data.after.ref.update({
                noProvidersNotificationSent: true,
                status: "no_providers_available",
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
        } catch (error) {
            logger.error("❌ notifyUserNoProviders error:", error);
        }
    }
);

// =============================================================================
// FUNCTION 5: Payment Timeout Enforcer
// =============================================================================
export const enforcePaymentTimeout = onSchedule(
    { schedule: TIMING.SCHEDULER_PAYMENT, region: "us-central1", timeZone: "Africa/Lagos" },
    async () => {
        const now = Date.now();

        const warningThreshold = admin.firestore.Timestamp.fromMillis(now - TIMING.PAYMENT_WARNING_AFTER_MS);
        const needsReminderSnapshot = await firestore
            .collection("serviceRequests")
            .where("status", "==", "accepted")
            .where("paymentStatus", "==", "unpaid")
            .where("paymentReminderSent", "==", false)
            .where("acceptedAt", "<=", warningThreshold)
            .get();

        for (const doc of needsReminderSnapshot.docs) {
            const data = doc.data();
            const userDoc = await firestore.collection("users").doc(data.userId).get();
            const userData = userDoc.data();

            if (userData?.fcmToken) {
                await sendPushNotification(
                    data.userId, userData.fcmToken,
                    "⏰ Payment Reminder",
                    `Please complete payment — you have ${TIMING.PAYMENT_WARNING_TEXT} remaining or it will be cancelled.`,
                    { requestId: doc.id, type: "payment_reminder", click_action: "OPEN_PAYMENT" }
                );
            }

            await doc.ref.update({
                paymentReminderSent: true,
                paymentReminderSentAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
        }

        const cancelThreshold = admin.firestore.Timestamp.fromMillis(now - TIMING.PAYMENT_EXPIRY_AFTER_MS);
        const overdueSnapshot = await firestore
            .collection("serviceRequests")
            .where("status", "==", "accepted")
            .where("paymentStatus", "==", "unpaid")
            .where("paymentReminderSent", "==", true)
            .where("acceptedAt", "<=", cancelThreshold)
            .get();

        for (const doc of overdueSnapshot.docs) {
            const data = doc.data();
            const requestId = doc.id;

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
        }
    }
);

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
            const { requestId, cartIds, amount, email, metadata, origin } = request.data;
            if (!requestId || !cartIds || !amount || !email) throw new Error("Missing required payment data");

            const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";

            const response = await axios.post(
                "https://api.paystack.co/transaction/initialize",
                {
                    email,
                    amount: amount * 100,
                    currency: "NGN",
                    reference: `${requestId}_${Date.now()}`,
                    callback_url: resolveCallbackUrl(origin),
                    metadata: {
                        userId, requestId, cartIds,
                        custom_fields: [{ display_name: "Service Request", variable_name: "request_id", value: requestId }],
                        ...metadata,
                    },
                    channels: ["card", "bank", "ussd", "qr", "mobile_money", "bank_transfer"],
                },
                { headers: { Authorization: `Bearer ${paystackSecretKey}`, "Content-Type": "application/json" } }
            );

            if (response.data.status) {
                await firestore.collection("payments").doc(response.data.data.reference).set({
                    userId, requestId, cartIds, amount,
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

                // 5. Build service object from first service
                const firstService = requestData.services?.[0] || {};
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
                    service: serviceObject,
                    duration: firstService.duration || "",
                    totalAmount: requestData.totalAmount || 0,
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


export const updateOrderStatus = onCall(
    { region: "us-central1" },
    async (request) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");

            const callerId = request.auth.uid;
            const { orderId, newStatus } = request.data;

            if (!orderId || !newStatus) throw new Error("orderId and newStatus are required");

            const PROVIDER_STATUSES = ["provider_en_route", "service_started", "completed"];
            const CLIENT_STATUSES = ["approved"];
            const ALL_VALID = [...PROVIDER_STATUSES, ...CLIENT_STATUSES];

            if (!ALL_VALID.includes(newStatus)) {
                throw new Error(`Invalid status: ${newStatus}. Valid: ${ALL_VALID.join(", ")}`);
            }

            const orderDoc = await firestore.collection("orders").doc(orderId).get();
            if (!orderDoc.exists) throw new Error("Order not found");

            const orderData = orderDoc.data()!;

            if (PROVIDER_STATUSES.includes(newStatus) && orderData.providerId !== callerId) {
                throw new Error("Unauthorized: only the assigned provider can update this order");
            }

            if (CLIENT_STATUSES.includes(newStatus) && orderData.userId !== callerId) {
                throw new Error("Unauthorized: only the client can approve the order");
            }

            // Update status + stamp the history entry
            await firestore.collection("orders").doc(orderId).update({
                orderStatus: newStatus,
                [`statusHistory.${newStatus}`]: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // Notify the other party
            const notifyUserId = PROVIDER_STATUSES.includes(newStatus)
                ? orderData.userId
                : orderData.providerId;

            const notifyUserDoc = await firestore.collection("users").doc(notifyUserId).get();
            const notifyUserData = notifyUserDoc.data();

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
            };

            if (notifyUserData?.fcmToken && statusMessages[newStatus]) {
                await sendPushNotification(
                    notifyUserId,
                    notifyUserData.fcmToken,
                    statusMessages[newStatus].title,
                    statusMessages[newStatus].body,
                    { orderId, type: "order_status_update", newStatus, click_action: "OPEN_ORDER_DETAILS" }
                );
            }

            logger.log(`✅ Order ${orderId} → ${newStatus} by ${callerId}`);

            return { success: true, orderId, newStatus };
        } catch (error: any) {
            logger.error("❌ updateOrderStatus error:", error);
            throw new Error(error.message || "Failed to update order status");
        }
    }
);




export const initializeConsultationPayment = onCall(
    { region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"] },
    async (request: any) => {
        try {
            if (!request.auth) throw new Error("User must be authenticated");

            const userId = request.auth.uid;
            const { providerId, consultationId, amount, email, metadata, origin } = request.data;

            if (!providerId || !consultationId || !amount || !email) {
                throw new Error("Missing required fields: providerId, consultationId, amount, email");
            }

            // Curfew: physical consultations must start by 10 PM (online is unrestricted).
            // Throws before any Paystack init, so no payment is created for an invalid booking.
            if (metadata?.consultationType === "physical") {
                const violation = curfewViolation(
                    metadata.preferredDate || "",
                    metadata.preferredTime || "",
                    "start-by",
                );
                if (violation) throw new Error(violation);
            }

            const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";
            const reference = `consultation_${consultationId}_${userId}_${Date.now()}`;

            const response = await axios.post(
                "https://api.paystack.co/transaction/initialize",
                {
                    email,
                    amount: amount * 100, // kobo
                    currency: "NGN",
                    reference,
                    callback_url: resolveCallbackUrl(origin),
                    metadata: {
                        userId,
                        providerId,
                        consultationId,
                        paymentType: "consultation",
                        custom_fields: [
                            {
                                display_name: "Consultation",
                                variable_name: "consultation_id",
                                value: consultationId,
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
                    providerId,
                    consultationId,
                    amount,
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
            const { providerId, consultationId } = paymentData;

            // 3. Idempotency guard
            if (paymentData.status === "success" && paymentData.bookingId) {
                logger.log(`⚠️ Consultation payment ${reference} already verified — returning existing booking`);
                return {
                    success: true,
                    message: "Payment already verified",
                    bookingId: paymentData.bookingId,
                };
            }

            // 4. Mark payment as successful
            await firestore.collection("payments").doc(reference).update({
                status: "success",
                verifiedAt: admin.firestore.FieldValue.serverTimestamp(),
                paystackResponse: response.data.data,
            });

            // 5. Fetch provider + consultation details
            const providerDoc = await firestore.collection("field-experts").doc(providerId).get();
            if (!providerDoc.exists) throw new Error("Provider not found in field-experts");

            const providerData = providerDoc.data()!;
            const consultations: any[] = providerData.consultations || [];
            const consultation = consultations.find((c: any) => c.id === consultationId);
            if (!consultation) throw new Error("Consultation not found on provider document");

            // 6. Fetch user profile
            const meta = response.data.data.metadata || {};
            const userDoc = await firestore.collection("users").doc(userId).get();
            const userData = userDoc.data() || {};


            const nowISO = new Date().toISOString();
            const bookingRef = firestore.collection("orders").doc();
            const bookingId = bookingRef.id;

            const upcomingEntry = {
                bookingId,
                consultationId,
                userId,
                userName: userData.firstName
                    ? `${userData.firstName} ${userData.lastName || ""}`.trim()
                    : meta.userName || "",
                userEmail: userData.email || meta.email || "",
                userPhone: userData.phoneNumber || meta.contactNumber || "",
                userProfileImage: userData.profileImage || "",
                consultationTitle: consultation.title || "",
                consultationBio: consultation.bio || "",
                consultationPrice: consultation.price || 0,
                amount: paymentData.amount,
                preferredDate: meta.preferredDate || "",
                preferredTime: meta.preferredTime || "",
                consultationType: meta.consultationType || "physical",
                address: meta.address || "",
                contactNumber: meta.contactNumber || "",
                paymentReference: reference,
                status: "upcoming",
                createdAt: nowISO,
            };

            // 8. Push to provider's upcomingConsultations array (atomic)
            await firestore.collection("field-experts").doc(providerId).update({
                upcomingConsultations: admin.firestore.FieldValue.arrayUnion(upcomingEntry),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // 9. Create consultationOrders doc for the user to track
            //    This is a top-level doc so serverTimestamp() is fine here
            await bookingRef.set({
                ...upcomingEntry,
                providerId,
                providerName: providerData.userName || "",
                providerPhone: providerData.phoneNumber || "",
                providerBio: providerData.bio || "",
                providerRating: providerData.rating || 0,
                orderType: "consultation",
                orderStatus: "upcoming",
                paymentStatus: "paid",
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // 10. Store bookingId on payment doc for idempotency
            await firestore.collection("payments").doc(reference).update({ bookingId });

            // 11. Send FCM push to provider
            const providerUserDoc = await firestore.collection("users").doc(providerId).get();
            const providerUserData = providerUserDoc.data();

            if (providerUserData?.fcmToken) {
                const clientName = upcomingEntry.userName || "A client";
                await sendPushNotification(
                    providerId,
                    providerUserData.fcmToken,
                    "📅 New Consultation Booked!",
                    `${clientName} just booked your "${consultation.title}" consultation.`,
                    {
                        bookingId,
                        consultationId,
                        userId,
                        type: "consultation_booked",
                        click_action: "OPEN_CONSULTATION_DETAILS",
                    },
                    "booking_updates"
                );
            }

            logger.log(`✅ Consultation booking created: ${bookingId} for provider ${providerId}`);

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



                // Check expertise match
                const expertise: any[] = expert.expertise || [];
                const offersExpertise = checkExpertiseMatch(request.expertiseType, expertise);
                if (!offersExpertise) continue;

                // Check they have at least one consultation available
                const consultations: any[] = expert.consultations || [];
                const matchingConsultations = consultations.filter(
                    (c: any) =>
                        (c.category || "").toLowerCase() ===
                        (request.expertiseType || "").toLowerCase()
                );
                if (matchingConsultations.length === 0) continue;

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
                        new Date(Date.now() + 30 * 60 * 1000) // 30-min window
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

            // Update the main consultationRequests doc
            await firestore.collection("consultationRequests").doc(requestId).update({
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
                paymentReminderSent: false,
                paymentReminderSentAt: null,
            });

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
            const { userName, userEmail, expertiseType, preferences, additionalNotes, userProfileImage } =
                request.data;

            if (!expertiseType) throw new Error("expertiseType is required");

            const firestore = admin.firestore();

            const requestRef = firestore.collection("consultationRequests").doc();
            const requestId = requestRef.id;

            await requestRef.set({
                requestId,
                userId,
                userName: userName || "",
                userEmail: userEmail || "",
                userProfileImage: userProfileImage || "",
                expertiseType,
                category: expertiseType,
                preferences: preferences || {},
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
    { schedule: "every 3 minutes", region: "us-central1", timeZone: "Africa/Lagos" },
    async () => {
        const twoMinutesAgo = admin.firestore.Timestamp.fromMillis(
            Date.now() - 2 * 60 * 1000
        );

        try {
            const snapshot = await firestore
                .collection("consultationRequests")
                .where("status", "==", "pending")
                .where("noExpertsNotificationSent", "==", false)
                .where("notificationSentAt", "<=", twoMinutesAgo)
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