// In-app notifications (users/{uid}/notifications) and FCM push, shared by
// every function that tells a user something.
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";

// Firestore, resolved when called: index.ts initialises the app after these imports load.
const db = () => admin.firestore();

/**
 * Persists an in-app notification document into `users/{userId}/notifications`.
 * Safe to call even if the user does not have push tokens or is offline.
 * @param {string} userId The recipient.
 * @param {string} title The notification title.
 * @param {string} body The notification body text.
 * @param {Record<string, string>} [data] Extra data; its type/ids pick the category and link.
 * @param {string} [explicitCategory] Category to use instead of the one inferred from data.
 * @param {string} [explicitLink] In-app link to use instead of the one inferred from data.
 * @return {Promise<void>} Resolves once saved (errors are logged, not thrown).
 */
export async function persistInAppNotification(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, string>,
  explicitCategory?: string,
  explicitLink?: string
): Promise<void> {
  if (!userId) return;
  try {
    const rawType = data?.type || "system";
    let category = explicitCategory || "system";
    if (!explicitCategory) {
      if (rawType.includes("message") || data?.conversationId) {
        category = "message";
      } else if (rawType.includes("consultation") || data?.requestId || data?.consultationId) {
        category = "consultation";
      } else if (rawType.includes("order") || data?.orderId) {
        category = "order";
      } else if (rawType.includes("wallet") || rawType.includes("payout") || rawType.includes("refund")) {
        category = "wallet";
      }
    }

    let link = explicitLink || "";
    if (!link && data) {
      if (data.orderId) {
        link = `/order/${data.orderId}`;
      } else if (data.requestId || data.consultationId) {
        link = `/order/consultation/${data.requestId || data.consultationId}`;
      } else if (data.conversationId) {
        link = `/messages?conversationId=${data.conversationId}`;
      } else if (category === "wallet") {
        link = "/wallet";
      }
    }

    await db().collection("users").doc(userId).collection("notifications").add({
      userId,
      title,
      body,
      category,
      type: rawType,
      link,
      data: data || {},
      read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    logger.log(`🔔 In-app notification saved for user ${userId}: "${title}" [${category}]`);
  } catch (err: any) {
    logger.error(`❌ Failed to persist in-app notification for user ${userId}:`, err);
  }
}

/**
 * Send an FCM push notification, deleting the user's stored token if FCM
 * reports it as invalid/unregistered. Always guarantees an in-app notification
 * is persisted in Firestore first.
 * @param {string} userId The recipient user's ID.
 * @param {string} [fcmToken] The recipient's FCM device token.
 * @param {string} title The notification title.
 * @param {string} body The notification body text.
 * @param {Record<string, string>} data Extra data payload delivered with the notification.
 * @param {string} [channelId] Android notification channel ID.
 * @return {Promise<void>} Resolves once the send attempt completes.
 */
export async function sendPushNotification(
  userId: string,
  fcmToken: string | undefined | null,
  title: string,
  body: string,
  data: Record<string, string>,
  channelId = "booking_updates"
): Promise<void> {
  // 1. Always persist in-app notification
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
      await db().collection("users").doc(userId).update({
        fcmToken: admin.firestore.FieldValue.delete(),
      });
    }
  }
}

/**
 * Unified notification dispatcher for users and service providers:
 * 1. Persists in-app notification in `users/{userId}/notifications`
 * 2. Fetches user's `fcmToken` from Firestore and delivers FCM push if available
 * @param {string} userId The recipient.
 * @param {Object} options Title, body, category, type, link, data and Android channel.
 * @return {Promise<void>} Resolves once sent (errors are logged, not thrown).
 */
export async function sendInAppNotificationAndPush(
  userId: string,
  options: {
    title: string;
    body: string;
    category?: "order" | "consultation" | "message" | "wallet" | "system";
    type?: string;
    link?: string;
    data?: Record<string, string>;
    channelId?: string;
  }
): Promise<void> {
  if (!userId) return;

  // 1. Persist to Firestore
  await persistInAppNotification(
    userId,
    options.title,
    options.body,
    {...(options.data || {}), type: options.type || "system"},
    options.category,
    options.link
  );

  // 2. Deliver FCM push
  try {
    const userDoc = await db().collection("users").doc(userId).get();
    const fcmToken = userDoc.data()?.fcmToken;
    if (fcmToken) {
      const payloadData: Record<string, string> = {
        ...(options.data || {}),
        category: options.category || "system",
        type: options.type || "system",
        link: options.link || "",
      };
      await admin.messaging().send({
        notification: {title: options.title, body: options.body},
        data: payloadData,
        token: fcmToken,
        android: {
          priority: "high",
          notification: {sound: "default", priority: "high", channelId: options.channelId || "booking_updates"},
        },
        apns: {
          payload: {aps: {sound: "default", badge: 1, contentAvailable: true}},
          headers: {"apns-priority": "10"},
        },
      });
      logger.log(`✅ FCM dispatched to user ${userId}`);
    }
  } catch (error: any) {
    logger.error(`❌ FCM error in sendInAppNotificationAndPush for ${userId}:`, error.message);
    if (
      error.code === "messaging/invalid-registration-token" ||
      error.code === "messaging/registration-token-not-registered"
    ) {
      await db().collection("users").doc(userId).update({
        fcmToken: admin.firestore.FieldValue.delete(),
      });
    }
  }
}
