import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import axios from "axios";
import {onCall} from "firebase-functions/https";
import {PLATFORM_ACCOUNTS, providerPendingAccount} from "./ledger/index.js";
import {EntryBuilder, moveMoney} from "./wallets.js";
import {recordEarningsHold} from "./holds.js";
import {PaymentFlaggedError, PurposeHandler, fulfillPayment, purposeOf, registerPurposeHandler} from "./fulfillment.js";
import {newPaymentReference} from "./paystack/client.js";
import {resolveCallbackUrl} from "./callback-url.js";
import {guardMoneyCall, treasuryError} from "./guards.js";
import {COURSE_PROVIDER_SHARE} from "../shared/pricing.js";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {naira, sendUserEmail} from "../shared/email.js";

// Firestore, resolved when called: index.ts initialises the app after these imports load.
const db = () => admin.firestore();


export const initializeCoursePayment = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"]},
  async (request: any) => {
    await guardMoneyCall(request, "payment_init");
    try {
      if (!request.auth) throw new Error("User must be authenticated");
      const userId = request.auth.uid;
      const {courseId, email, origin} = request.data;
      if (!courseId || !email) {
        throw new Error("Missing required fields: courseId, email");
      }

      // Fetch course
      const courseDoc = await db().collection("courses").doc(courseId).get();
      let courseData: any = null;
      if (courseDoc.exists) {
        courseData = {id: courseDoc.id, ...courseDoc.data()};
      } else {
        // Check in field-experts courses array as fallback
        const expertsSnap = await db().collection("field-experts").get();
        for (const expDoc of expertsSnap.docs) {
          const data = expDoc.data();
          const found = (data.courses || []).find((c: any) => c.id === courseId);
          if (found) {
            courseData = {...found, providerId: expDoc.id};
            break;
          }
        }
      }

      if (!courseData) throw new Error("Course not found");
      // As in wallet checkout: an author buying their own course could grade themselves a certificate.
      if (courseData.providerId && courseData.providerId === userId) throw new Error("You cannot buy your own course");

      const price = Number(courseData.price);
      if (!price || price <= 0) {
        throw new Error("Invalid course price");
      }

      const existingEnrollment = await db().collection("courseEnrollments").doc(`${userId}_${courseId}`).get();
      if (existingEnrollment.data()?.paymentStatus === "paid") {
        throw new Error("You are already enrolled in this course");
      }

      const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY || "";
      const reference = newPaymentReference("course");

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
            "Authorization": `Bearer ${paystackSecretKey}`,
            "Content-Type": "application/json",
          },
        }
      );

      if (response.data.status) {
        await db().collection("payments").doc(reference).set({
          userId,
          courseId,
          providerId: courseData.providerId || "",
          amount: price,
          reference,
          access_code: response.data.data.access_code,
          status: "pending",
          paymentType: "course",
          purpose: "course",
          amountKobo: Math.round(price * 100),
          courseTitle: courseData.title || "",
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
      // treasuryError logs it and keeps the message: a plain Error reaches the app as "INTERNAL" (BUG-047).
      throw treasuryError("initializeCoursePayment", error);
    }
  }
);


/**
 * Tell the student they're in (app + an email receipt) and the instructor they
 * have a new student. Used by the card and wallet paths. Never throws.
 * @param {object} o Who, which course, what was paid.
 */
export async function tellCourseEnrolled(o: {
  userId: string; studentName: string; providerId: string; courseId: string; courseTitle: string; amount: number;
}): Promise<void> {
  await sendInAppNotificationAndPush(o.userId, {
    title: "🎓 You're enrolled!",
    body: `You now have access to ${o.courseTitle}. Start learning whenever you're ready.`,
    category: "order", type: "course_enrolled", link: `/courses/${o.courseId}/learn`,
    data: {type: "course_enrolled", courseId: o.courseId},
  }).catch((e) => logger.warn("Course student notification error:", e));
  if (o.providerId && o.providerId !== o.userId) {
    await sendInAppNotificationAndPush(o.providerId, {
      title: "🎓 New student",
      body: `${o.studentName} enrolled in ${o.courseTitle}.`,
      category: "order", type: "course_sold", link: `/field-experts/course-details/${o.courseId}`,
      data: {type: "course_sold", courseId: o.courseId},
    }).catch((e) => logger.warn("Course instructor notification error:", e));
  }
  await sendUserEmail(o.userId, {
    subject: `You're enrolled: ${o.courseTitle}`,
    title: "You're enrolled!",
    emoji: "🎓",
    paragraphs: [`You now have access to ${o.courseTitle}.`, "Learn at your own pace, then take the exam to earn your certificate."],
    details: [["Course", o.courseTitle], ["Paid", naira(o.amount)]],
    cta: {label: "Start learning", path: `/courses/${o.courseId}/learn`, app: "user"},
  });
}

/**
 * Fulfil a paid course: activate the learner's enrollment, add the course to
 * their Orders, and hold the money in escrow on the ledger.
 * @param {FirebaseFirestore.Transaction} t The fulfilment transaction.
 * @param {HandlerContext} ctx The payment, the Paystack charge and who is fulfilling it.
 * @return {Promise<HandlerOutcome>} The enrollment, plus a post-commit log.
 */
const fulfillCoursePayment: PurposeHandler = async (t, {db, reference, payment, transaction, source}) => {
  const userId = String(payment.userId || "");
  const courseId = String(payment.courseId || "");
  if (!userId || !courseId) throw new PaymentFlaggedError("Course payment is missing its userId or courseId");

  const enrollmentId = `${userId}_${courseId}`;
  const enrollmentRef = db.collection("courseEnrollments").doc(enrollmentId);
  const courseRef = db.collection("courses").doc(courseId);

  // ---- reads ----
  const [enrollmentSnap, courseSnap, userSnap] = await Promise.all([
    t.get(enrollmentRef),
    t.get(courseRef),
    t.get(db.collection("users").doc(userId)),
  ]);
  const enrollment = enrollmentSnap.data();
  if (enrollment?.paymentStatus === "paid") {
    if (enrollment.paymentReference === reference) {
      return {result: {enrollmentId, courseId}, paymentFields: {enrollmentId}};
    }
    throw new PaymentFlaggedError(
      `Learner is already enrolled in course ${courseId} (paid with ${enrollment.paymentReference}); this second charge needs a refund`
    );
  }

  const courseData = courseSnap.data();
  const courseTitle = courseData?.title || payment.courseTitle || "Course";
  const providerId = courseData?.providerId || payment.providerId || "";

  // A course is delivered on payment, so it settles at once: the provider's
  // share goes into the 48-hour hold, the platform keeps the rest.
  const journalId = `paystack:charge:${reference}`;
  const priceKobo = transaction.amountKobo;
  const payoutKobo = providerId && providerId !== userId ? Math.round(priceKobo * COURSE_PROVIDER_SHARE) : 0;
  const payoutNaira = payoutKobo / 100;
  const builder = new EntryBuilder()
    .debit(PLATFORM_ACCOUNTS.paystackClearing.accountId, priceKobo)
    .credit(PLATFORM_ACCOUNTS.commissionRevenue.accountId, priceKobo - payoutKobo);
  if (payoutKobo > 0) builder.credit(providerPendingAccount(providerId), payoutKobo);
  if (transaction.feesKobo > 0 && transaction.feesKobo < priceKobo) {
    builder
      .debit(PLATFORM_ACCOUNTS.paystackFees.accountId, transaction.feesKobo)
      .credit(PLATFORM_ACCOUNTS.paystackClearing.accountId, transaction.feesKobo);
  }

  await moveMoney(db, t, {
    journalId,
    type: "course_payment",
    description: `Card payment for course ${courseId}`,
    entries: builder.entries,
    actor: {type: "system", id: `paystack:${source}`},
    refs: {paystackReference: reference, courseId, userId},
    wallets: payoutKobo > 0 ? [{
      uid: providerId,
      counters: {heldEarnings: payoutNaira, totalEarnings: payoutNaira},
      record: {
        type: "course_payout",
        title: `Course Sale: ${courseTitle}`,
        description: "Student enrollment earnings, held for 48 hours",
        amount: payoutNaira,
        direction: "credit",
      },
    }] : [],
  });
  if (payoutKobo > 0) {
    recordEarningsHold(db, t, {journalId, providerId, amountNaira: payoutNaira, description: `Course sale: ${courseTitle}`});
  }

  const userData = userSnap.data() || {};
  const studentName = userData.firstName ?
    `${userData.firstName} ${userData.lastName || ""}`.trim() :
    userData.userName || "Learner";
  const amountPaid = transaction.amountKobo / 100;

  // ---- writes ----
  t.set(enrollmentRef, {
    id: enrollmentId,
    userId,
    userName: studentName,
    userEmail: userData.email || "",
    courseId,
    courseTitle,
    providerId,
    paymentStatus: "paid",
    paymentReference: reference,
    amountPaid,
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
  }, {merge: true});

  // Order entry for the Orders tab
  const bookingRef = db.collection("orders").doc();
  t.set(bookingRef, {
    bookingId: enrollmentId,
    trackOrderId: bookingRef.id,
    orderType: "course",
    orderStatus: "confirmed",
    paymentStatus: "paid",
    courseName: courseTitle,
    totalAmount: amountPaid,
    userId,
    userName: studentName,
    userEmail: userData.email || "",
    providerId,
    paymentReference: reference,
    ledgerJournalId: `paystack:charge:${reference}`,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  if (courseSnap.exists) {
    t.update(courseRef, {
      enrolledCount: admin.firestore.FieldValue.increment(1),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  return {
    result: {enrollmentId, courseId},
    paymentFields: {enrollmentId},
    afterCommit: async () => {
      logger.log(`✅ Course enrollment created: ${enrollmentId} for user ${userId}`);
      await tellCourseEnrolled({userId, studentName, providerId, courseId, courseTitle, amount: Number(amountPaid) || 0});
    },
  };
};

registerPurposeHandler("course", fulfillCoursePayment);

export const verifyCoursePayment = onCall(
  {region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY", "EMAIL_PASSWORD"]},
  async (request: any) => {
    await guardMoneyCall(request, "payment_verify");
    try {
      if (!request.auth) throw new Error("User must be authenticated");
      const {reference} = request.data;
      if (!reference) throw new Error("Payment reference is required");

      const paymentDoc = await db().collection("payments").doc(reference).get();
      if (!paymentDoc.exists) throw new Error("Course payment record not found");
      const paymentData = paymentDoc.data()!;
      if (paymentData.userId !== request.auth.uid) throw new Error("Unauthorized: this payment belongs to another user");
      if (purposeOf(paymentData) !== "course") throw new Error("This reference is not a course payment");

      // The webhook usually got here first; this is the browser's fallback.
      const outcome = await fulfillPayment(db(), reference, "callback");
      if (outcome.status === "fulfilled" || outcome.status === "already_fulfilled") {
        const {enrollmentId, courseId} = outcome.result as {enrollmentId: string; courseId: string};
        return {
          success: true,
          message: outcome.status === "fulfilled" ? "Course enrolled successfully" : "Course already enrolled",
          enrollmentId,
          courseId,
        };
      }
      if (outcome.status === "flagged") {
        throw new Error("We received your payment but couldn't unlock the course automatically. Our team has been alerted and will contact you.");
      }
      throw new Error("Payment verification failed - transaction not successful");
    } catch (error: any) {
      // treasuryError logs it and keeps the message: a plain Error reaches the app as "INTERNAL" (BUG-047).
      throw treasuryError("verifyCoursePayment", error);
    }
  }
);
