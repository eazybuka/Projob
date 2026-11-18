// =============================================================================
// WALLET CALLABLES — top up the wallet by card (Paystack), confirm a top-up,
// and pay for a service, consultation, course or ticket from the wallet.
// Moved from index.ts as is; money moves through wallets.ts (moveMoney).
// =============================================================================

import {requireFeature} from "../shared/features.js";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {tellCourseEnrolled} from "./course-payments.js";
import {HOT_OPTIONS} from "../options.js";
import {onCall} from "firebase-functions/https";
import {HttpsError} from "firebase-functions/v2/https";
import axios from "axios";
import {PLATFORM_ACCOUNTS, providerPendingAccount, userWalletAccount} from "./ledger/index.js";
import {EntryBuilder, WalletLeg, moveMoney, toKobo} from "./wallets.js";
import {recordEarningsHold} from "./holds.js";
import {fulfillPayment, purposeOf} from "./fulfillment.js";
import {newPaymentReference} from "./paystack/client.js";
import {resolveCallbackUrl} from "./callback-url.js";
import {guardMoneyCall} from "./guards.js";
import {SERVICE_MAINTENANCE_FEE, computeServicePricing, COURSE_PROVIDER_SHARE} from "../shared/pricing.js";
import {assertConsultationSlotBookable} from "./consultation-payments.js";
import {START_OTP_TTL_MS, generateStartOtp, parseServiceDateTime, toWatInstant} from "../shared/scheduling.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {emailConsultationBooked} from "../shared/booking-emails.js";
import {expertPrivateRef} from "../shared/expert-private.js";

// Firestore, resolved when called: index.ts initialises the app after these imports load.
const db = () => admin.firestore();

/**
 * Initialize a Wallet Top-up payment via Paystack.
 */
export const initializeWalletTopUp = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true},
  async (request) => {
    await guardMoneyCall(request, "payment_init");
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

    const userId = request.auth.uid;
    const {amount, origin} = request.data || {};
    const parsedAmount = Number(amount);

    if (!parsedAmount || isNaN(parsedAmount) || parsedAmount < 100) {
      throw new HttpsError("invalid-argument", "Minimum top up amount is ₦100");
    }
    if (!Number.isInteger(parsedAmount)) {
      throw new HttpsError("invalid-argument", "Top up amount must be a whole naira amount");
    }

    const userDoc = await db().collection("users").doc(userId).get();
    const userData = userDoc.data() || {};
    const userEmail = userData.email || request.auth.token?.email || "";

    if (!userEmail) {
      throw new HttpsError("failed-precondition", "User email is required for payment initialization");
    }

    const paystackSecret = process.env.PAYSTACK_SECRET_KEY || "";
    if (!paystackSecret) {
      throw new HttpsError("failed-precondition", "Paystack secret key is not configured");
    }

    const reference = newPaymentReference("topup");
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
            "Authorization": `Bearer ${paystackSecret}`,
            "Content-Type": "application/json",
          },
        }
      );

      if (response.data?.status && response.data?.data?.authorization_url) {
        await db().collection("payments").doc(reference).set({
          reference,
          userId,
          amount: parsedAmount,
          amountKobo: Math.round(parsedAmount * 100),
          type: "wallet_topup",
          paymentType: "wallet_topup",
          purpose: "wallet_topup",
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
 * Browser fallback after Paystack redirects back from a top-up. The signed
 * webhook normally credits the wallet first; this returns the same result.
 */
export const verifyWalletTopUp = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"], cors: true},
  async (request) => {
    await guardMoneyCall(request, "payment_verify");
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

    const {reference} = request.data || {};
    if (!reference) throw new HttpsError("invalid-argument", "Payment reference is required");

    // The reference must be the caller's own wallet top-up. Without this, a
    // service/course/ticket reference could be credited to the wallet AND
    // redeemed for the booking — one charge spent twice.
    const paymentSnap = await db().collection("payments").doc(reference).get();
    const paymentRecord = paymentSnap.data();
    if (!paymentRecord || purposeOf(paymentRecord) !== "wallet_topup") {
      throw new HttpsError("invalid-argument", "This reference is not a wallet top-up");
    }
    if (paymentRecord.userId !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Unauthorized: this payment belongs to another user");
    }

    try {
      const outcome = await fulfillPayment(db(), reference, "callback");
      if (outcome.status === "fulfilled" || outcome.status === "already_fulfilled") {
        const {amount, balance} = outcome.result as {amount: number; balance: number};
        return {success: true, message: "Wallet topped up successfully", amount, balance};
      }
      if (outcome.status === "flagged") {
        throw new Error("We received your payment but couldn't credit it automatically. Our team has been alerted.");
      }
      throw new Error("Payment verification failed or transaction was not successful");
    } catch (error: any) {
      logger.error("❌ verifyWalletTopUp error:", error);
      throw new HttpsError("internal", error.message || "Failed to verify wallet top-up");
    }
  }
);

/**
 * Universal Frictionless Checkout: Pay with EazyBuka Wallet.
 * Supports services, courses, event tickets, and consultations.
 */
export const payWithWallet = onCall(
  {...HOT_OPTIONS, region: "us-central1", cors: true, secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    await guardMoneyCall(request, "wallet_pay");
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");

    const userId = request.auth.uid;
    const {paymentType, targetId} = request.data || {};

    if (!paymentType || !targetId) {
      throw new HttpsError("invalid-argument", "Missing paymentType or targetId");
    }

    if (paymentType === "service") {
      // Paused for launch (AC-07).
      await requireFeature("services", "On-demand services aren't available yet.");
      const requestId = targetId;
      const requestRef = db().collection("serviceRequests").doc(requestId);
      const requestDoc = await requestRef.get();
      if (!requestDoc.exists) throw new HttpsError("not-found", "Service request not found");

      const requestData = requestDoc.data()!;
      if (requestData.userId !== userId) {
        throw new HttpsError("permission-denied", "Unauthorized: you do not own this service request");
      }
      if (requestData.status !== "accepted") {
        throw new HttpsError("failed-precondition", `Cannot pay for request in status '${requestData.status}'`);
      }

      // Same pricing as the client payment summary & Paystack checkout
      const pricing = computeServicePricing(requestData);
      const servicesList = pricing.servicesList;
      const finalTotal = pricing.grossTotal;

      const startOtp = generateStartOtp();

      const orderRef = db().collection("orders").doc();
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

      await db().runTransaction(async (t) => {
        // Re-check status inside the transaction: a double tap must not pay twice.
        const freshRequest = await t.get(requestRef);
        if (freshRequest.data()?.status !== "accepted") {
          throw new Error("This booking has already been paid or is no longer awaiting payment");
        }

        // Wallet → escrow until the job is approved.
        await moveMoney(db(), t, {
          journalId: `order:${orderId}:wallet_payment`,
          type: "wallet_payment",
          description: `Wallet payment for service request ${requestId}`,
          entries: new EntryBuilder()
            .debit(userWalletAccount(userId), toKobo(finalTotal))
            .credit(PLATFORM_ACCOUNTS.escrow.accountId, toKobo(finalTotal))
            .entries,
          actor: {type: "user", id: userId},
          refs: {orderId, requestId},
          wallets: [{
            uid: userId,
            balanceDelta: -finalTotal,
            counters: {totalSpending: finalTotal},
            record: {
              type: "service_payment",
              title: `Service Payment: ${serviceObject.subServiceName || serviceObject.serviceName || "Service"}`,
              description: `Paid with EazyBuka Wallet for booking ${requestId}`,
              orderId,
              reference: `wal_svc_${orderId}`,
            },
          }],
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
          const incomingRef = db().collection("users").doc(requestData.acceptedBy).collection("incomingBookings").doc(requestId);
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
            servicesSubtotal: pricing.servicesSubtotal,
            transportFee: pricing.transportFee,
            vatAmount: pricing.vatAmount,
            maintenanceFee: pricing.maintenanceFee,
            grossTotal: finalTotal,
            platformCommissionRate: SERVICE_MAINTENANCE_FEE,
            platformCommissionAmount: pricing.platformCommission,
            providerServiceEarnings: pricing.providerServiceEarnings,
            providerTransportEarnings: pricing.transportFee,
            providerTotalPayout: pricing.providerTotalPayout,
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
          ledgerJournalId: `order:${orderId}:wallet_payment`,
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
        // customer (see db().rules) — the order doc itself is readable
        // by the assigned provider too, so the code can't live there.
        const orderSecretRef = db().collection("orderSecrets").doc(orderId);
        t.set(orderSecretRef, {
          startOtp,
          startOtpExpiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + START_OTP_TTL_MS),
          startOtpAttempts: 0,
          userId: requestData.userId,
        });
      });

      logger.log(`✅ Paid service ${requestId} with wallet. Created order: ${orderId}`);

      if (requestData.acceptedBy) {
        await sendInAppNotificationAndPush(requestData.acceptedBy, {
          title: "💰 New Confirmed Order!",
          body: `${requestData.userName || "A client"} has completed payment with wallet. Your order is confirmed!`,
          category: "order",
          type: "payment_confirmed",
          link: `/bookings/services/${orderId}`,
          data: {requestId, orderId, type: "payment_confirmed", click_action: "OPEN_ORDER_DETAILS"},
        }).catch((e) => logger.warn("Provider order notification error:", e));
      }

      await sendInAppNotificationAndPush(userId, {
        title: "🎉 Payment Successful!",
        body: "Your booking payment has been confirmed via your EazyBuka Wallet.",
        category: "order",
        type: "order_confirmed",
        link: `/order/${orderId}`,
        data: {requestId, orderId, type: "order_confirmed", click_action: "OPEN_ORDER_DETAILS"},
      }).catch((e) => logger.warn("Client order notification error:", e));

      if (requestData.acceptedBy) {
        await db().collection("conversations").doc(orderId).set({
          orderId,
          participants: [userId, requestData.acceptedBy],
          userId,
          userName: requestData.userName || "Client",
          userProfileImage: requestData.userProfileImage || "",
          expertId: requestData.acceptedBy,
          expertName: requestData.acceptedByName || "Service Specialist",
          expertProfileImage: requestData.acceptedByProfileImage || "",
          title: firstService.serviceName || "Service Booking",
          lastMessage: "",
          lastMessageAt: null,
          lastSenderId: "",
          readBy: [],
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, {merge: true}).catch((e) => logger.warn("Conversation seeding error:", e));
      }

      return {success: true, orderId, trackOrderId: orderId};
    }

    if (paymentType === "course") {
      const courseId = targetId;
      const courseDoc = await db().collection("courses").doc(courseId).get();
      if (!courseDoc.exists) throw new HttpsError("not-found", "Course not found");
      // Only a published course can be bought (BUG-060).
      if (courseDoc.data()?.status !== "published") {
        throw new HttpsError("failed-precondition", "This course isn't available to buy right now");
      }

      const courseData = courseDoc.data()!;
      const coursePrice = Number(courseData.price) || 0;
      const providerId = courseData.providerId || "";
      if (!coursePrice || coursePrice <= 0) throw new HttpsError("failed-precondition", "Invalid course price");
      if (providerId && providerId === userId) throw new HttpsError("failed-precondition", "You cannot buy your own course");
      // Same deterministic id as verifyCoursePayment, so a learner can never be
      // charged twice for one course (wallet double tap, or wallet + card).
      const enrollmentId = `${userId}_${courseId}`;
      const enrollmentRef = db().collection("courseEnrollments").doc(enrollmentId);
      const bookingRef = db().collection("orders").doc();

      const userDoc = await db().collection("users").doc(userId).get();
      const userData = userDoc.data() || {};
      const studentName = userData.firstName ?
        `${userData.firstName} ${userData.lastName || ""}`.trim() :
        userData.userName || "Learner";

      await db().runTransaction(async (t) => {
        const existingEnrollment = await t.get(enrollmentRef);
        if (existingEnrollment.data()?.paymentStatus === "paid") {
          throw new Error("You are already enrolled in this course");
        }

        // A course is delivered on payment, so it settles at once: the provider's
        // share goes into the 48-hour hold, the platform keeps the rest.
        const journalId = `order:${bookingRef.id}:wallet_payment`;
        const priceKobo = toKobo(coursePrice);
        const payoutKobo = providerId ? Math.round(priceKobo * COURSE_PROVIDER_SHARE) : 0;
        const payoutNaira = payoutKobo / 100;
        const builder = new EntryBuilder()
          .debit(userWalletAccount(userId), priceKobo)
          .credit(PLATFORM_ACCOUNTS.commissionRevenue.accountId, priceKobo - payoutKobo);
        if (payoutKobo > 0) builder.credit(providerPendingAccount(providerId), payoutKobo);

        const wallets: WalletLeg[] = [{
          uid: userId,
          balanceDelta: -coursePrice,
          counters: {totalSpending: coursePrice},
          record: {
            type: "course_payment",
            title: `Course Enrollment: ${courseData.title || "Course"}`,
            description: "Enrolled in course using EazyBuka Wallet",
            orderId: bookingRef.id,
            reference: `wal_crs_${bookingRef.id}`,
          },
        }];
        if (payoutKobo > 0) {
          wallets.push({
            uid: providerId,
            counters: {heldEarnings: payoutNaira, totalEarnings: payoutNaira},
            record: {
              type: "course_payout",
              title: `Course Sale: ${courseData.title || "Course"}`,
              description: "Student enrollment earnings, held for 48 hours",
              orderId: bookingRef.id,
              amount: payoutNaira,
              direction: "credit",
            },
          });
        }

        await moveMoney(db(), t, {
          journalId,
          type: "course_wallet_payment",
          description: `Wallet payment for course ${courseId}`,
          entries: builder.entries,
          actor: {type: "user", id: userId},
          refs: {courseId, orderId: bookingRef.id},
          wallets,
        });
        if (payoutKobo > 0) {
          recordEarningsHold(db(), t, {
            journalId,
            providerId,
            amountNaira: payoutNaira,
            orderId: bookingRef.id,
            description: `Course sale: ${courseData.title || "Course"}`,
          });
        }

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
          examSchedule: {status: "not_scheduled"},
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
          ledgerJournalId: journalId,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });

      await tellCourseEnrolled({
        userId, studentName, providerId, courseId, courseTitle: courseData.title || "Course", amount: Number(coursePrice) || 0,
      });
      return {success: true, enrollmentId, courseId};
    }

    if (paymentType === "consultation") {
      const requestId = targetId;
      const requestRef = db().collection("consultationRequests").doc(requestId);
      const requestDoc = await requestRef.get();
      if (!requestDoc.exists) throw new HttpsError("not-found", "Consultation request not found");

      const requestData = requestDoc.data()!;
      if (requestData.userId !== userId) {
        throw new HttpsError("permission-denied", "Unauthorized: you do not own this consultation request");
      }
      if (requestData.status !== "accepted") {
        throw new HttpsError("failed-precondition", `Cannot pay for consultation in status '${requestData.status}'`);
      }

      const meta = request.data?.metadata || {};
      const expertId = requestData.acceptedBy;
      if (!expertId) throw new HttpsError("failed-precondition", "Consultation has no accepted expert");
      // Same curfew and double-booking checks as card checkout, before any money moves.
      try {
        await assertConsultationSlotBookable(requestData, meta, db());
      } catch (err: any) {
        throw new HttpsError("failed-precondition", err.message);
      }

      const expertDoc = await db().collection("users").doc(expertId).get();
      const expertData = expertDoc.data() || {};
      const userDoc = await db().collection("users").doc(userId).get();
      const userData = userDoc.data() || {};

      const hours: number = requestData.preferences?.hours || 1;
      const ratePerHour: number = requestData.ratePerHour || 0;
      const subtotal: number = requestData.quotedSubtotal || (ratePerHour * hours);
      const vat: number = requestData.quotedVat || Math.round(subtotal * 0.075);
      const totalAmount: number = requestData.quotedAmount || (subtotal + vat);

      const sessionType: "online" | "physical" =
        (meta.sessionType || requestData.preferences?.sessionType) === "online" ? "online" : "physical";
      const preferredDate = meta.preferredDate || "";
      const preferredTime = meta.preferredTime || "";

      const startInstant = toWatInstant(preferredDate, preferredTime);
      const sessionEndsAt = startInstant ?
        admin.firestore.Timestamp.fromMillis(startInstant.getTime() + hours * 60 * 60 * 1000) :
        null;

      const clientName = userData.firstName ?
        `${userData.firstName} ${userData.lastName || ""}`.trim() :
        meta.userName || requestData.userName || "";
      const expertName = expertData.userName || requestData.acceptedByName || "Your expert";

      const startOtp = generateStartOtp();
      const bookingRef = db().collection("orders").doc();
      const bookingId = bookingRef.id;

      await db().runTransaction(async (t) => {
        // Re-check status inside the transaction: a double tap must not pay twice.
        const freshRequest = await t.get(requestRef);
        if (freshRequest.data()?.status !== "accepted") {
          throw new Error("This consultation has already been paid or is no longer awaiting payment");
        }

        // Wallet → escrow until the consultation is resolved.
        await moveMoney(db(), t, {
          journalId: `order:${bookingId}:wallet_payment`,
          type: "wallet_payment",
          description: `Wallet payment for consultation ${requestId}`,
          entries: new EntryBuilder()
            .debit(userWalletAccount(userId), toKobo(totalAmount))
            .credit(PLATFORM_ACCOUNTS.escrow.accountId, toKobo(totalAmount))
            .entries,
          actor: {type: "user", id: userId},
          refs: {orderId: bookingId, requestId},
          wallets: [{
            uid: userId,
            balanceDelta: -totalAmount,
            counters: {totalSpending: totalAmount},
            record: {
              type: "consultation_payment",
              title: `Consultation Payment: ${requestData.expertiseType || "Specialist Advisory"}`,
              description: `Paid with EazyBuka Wallet for consultation ${requestId}`,
              orderId: bookingId,
              reference: `wal_cns_${bookingId}`,
            },
          }],
        });

        t.set(bookingRef, {
          bookingId: requestId,
          requestId,
          trackOrderId: bookingId,
          orderType: "consultation",
          orderStatus: "confirmed",
          paymentStatus: "paid",
          paymentMethod: "wallet",
          status: "confirmed",
          startOtpVerified: false,

          consultationName: requestData.expertiseType || "Consultation",
          mode: sessionType,
          duration: `${hours} ${hours === 1 ? "hour" : "hours"}`,
          date: preferredDate,
          time: preferredTime,

          hours,
          ratePerHour,
          subtotal,
          vat,
          // The expert's payout is 85% of `subtotal` plus this (consultationExpertPayout).
          transportFee: Number(requestData.transportFee) || 0,
          maintenanceFee: Number(requestData.maintenanceFee) || 0,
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
          expertiseType: requestData.expertiseType || "",

          providerId: expertId,
          providerName: expertName,
          providerPhone: expertData.phoneNumber || "",
          providerProfileImage: expertData.profileImage || "",
          providerBio: expertData.bio || "",
          providerRating: expertData.rating || 0,
          providerLocation: expertData.location || null,

          paymentReference: `wal_cns_${bookingId}`,
          ledgerJournalId: `order:${bookingId}:wallet_payment`,
          rating: null,
          review: null,
          ratedAt: null,
          statusHistory: {
            confirmed: admin.firestore.FieldValue.serverTimestamp(),
          },
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        const orderSecretRef = db().collection("orderSecrets").doc(bookingId);
        t.set(orderSecretRef, {
          startOtp,
          startOtpExpiresAt: admin.firestore.Timestamp.fromMillis(Date.now() + START_OTP_TTL_MS),
          startOtpAttempts: 0,
          userId,
        });

        t.update(requestRef, {
          status: "confirmed",
          paymentStatus: "paid",
          paymentMethod: "wallet",
          bookingId,
          paymentReference: `wal_cns_${bookingId}`,
          paymentCompletedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });

      // Update the expert's booking queue (private: it holds the client's
      // address and phone) and send a push notification.
      await expertPrivateRef(expertId, db()).set({
        upcomingConsultations: admin.firestore.FieldValue.arrayUnion({
          bookingId,
          requestId,
          userId,
          userName: clientName,
          expertiseType: requestData.expertiseType || "",
          hours,
          sessionType,
          totalAmount,
          preferredDate,
          preferredTime,
          address: meta.address || "",
          contactNumber: meta.contactNumber || "",
          paymentReference: `wal_cns_${bookingId}`,
          status: "confirmed",
          createdAt: new Date().toISOString(),
        }),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, {merge: true}).catch((e) => logger.warn("Failed to update the expert's booking queue:", e));

      await sendInAppNotificationAndPush(expertId, {
        title: "📅 New Consultation Booked!",
        body: `${clientName || "A client"} booked a ${hours}-hour ${sessionType} consultation with you (Paid via Wallet).`,
        category: "consultation",
        type: "consultation_booked",
        link: "/field-experts/consultations",
        data: {
          bookingId,
          requestId,
          userId,
          type: "consultation_booked",
          click_action: "OPEN_CONSULTATION_DETAILS",
        },
      }).catch((e) => logger.warn("Expert notification error:", e));

      await sendInAppNotificationAndPush(userId, {
        title: "📅 Consultation Confirmed!",
        body: `Your ${hours}-hour ${sessionType} consultation with ${expertName} is confirmed (Paid via Wallet).`,
        category: "consultation",
        type: "consultation_confirmed",
        link: `/order/consultation/${requestId}`,
        data: {
          bookingId,
          requestId,
          expertId,
          type: "consultation_confirmed",
          click_action: "OPEN_CONSULTATION_DETAILS",
        },
      }).catch((e) => logger.warn("Client notification error:", e));
      await emailConsultationBooked({
        userId, expertId, requestId, clientName, expertName, hours, sessionType,
        preferredDate, preferredTime: String(preferredTime || ""), totalAmount, address: String(meta.address || ""),
      });

      logger.log(`✅ Paid consultation ${requestId} with wallet. Created order: ${bookingId}`);
      return {success: true, orderId: bookingId, trackOrderId: bookingId, bookingId};
    }

    throw new HttpsError("invalid-argument", `Unsupported wallet payment type '${paymentType}'`);
  }
);
