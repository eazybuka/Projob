import {FieldValue, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onCall} from "firebase-functions/https";
import {HttpsError} from "firebase-functions/v2/https";
import {sendInAppNotificationAndPush} from "./shared/notifications.js";

// =============================================================================
// MARKETPLACE PRODUCT REVIEWS
//
// Only a buyer whose order was delivered may review an item in it, once.
// A review of 4 stars or more on an order still in its return window
// (spec 0009 Phase 3) pays the seller at once: the buyer is clearly happy.
// A lower one leaves the window open, so an unhappy buyer can still return it.
// The review (product_reviews/{orderId}_{productId}), the product's running
// rating and the order's reviewedItems flag are written together here;
// firestore.rules keeps clients from writing any of them directly.
// =============================================================================

const db = () => getFirestore();

const REVIEWABLE = ["delivered", "completed"];
/** The lowest rating that ends the return window early. */
export const RELEASING_RATING = 4;
const MAX_TITLE = 120;
const MAX_COMMENT = 2000;
const MAX_IMAGES = 6;

export interface ProductReviewInput {
  orderId: string;
  productId: string;
  rating: number;
  title: string;
  comment: string;
  images: string[];
}

/**
 * Check and tidy what the client sent.
 * @param {unknown} raw The callable payload.
 * @return {ProductReviewInput} Clean input.
 */
export function parseProductReview(raw: unknown): ProductReviewInput {
  const d = (raw || {}) as Record<string, unknown>;
  const orderId = typeof d.orderId === "string" ? d.orderId.trim() : "";
  const productId = typeof d.productId === "string" ? d.productId.trim() : "";
  if (!orderId || !productId) throw new HttpsError("invalid-argument", "orderId and productId are required");
  const rating = Number(d.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new HttpsError("invalid-argument", "Rating must be a whole number from 1 to 5");
  }
  const images = Array.isArray(d.images) ? d.images : [];
  if (images.length > MAX_IMAGES || images.some((u) => typeof u !== "string" || !u.startsWith("https://"))) {
    throw new HttpsError("invalid-argument", `Up to ${MAX_IMAGES} photo links are allowed`);
  }
  return {
    orderId,
    productId,
    rating,
    title: (typeof d.title === "string" ? d.title : "").trim().slice(0, MAX_TITLE),
    comment: (typeof d.comment === "string" ? d.comment : "").trim().slice(0, MAX_COMMENT),
    images: images as string[],
  };
}

export const submitProductReview = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "User must be authenticated");
    const uid = request.auth.uid;
    const input = parseProductReview(request.data);

    const orderRef = db().collection("product_orders").doc(input.orderId);
    const productRef = db().collection("products").doc(input.productId);
    const reviewRef = db().collection("product_reviews").doc(`${input.orderId}_${input.productId}`);
    const userSnap = await db().collection("users").doc(uid).get();
    const buyerName = String(userSnap.get("fullName") || userSnap.get("name") || request.auth.token.name || "Buyer");
    const buyerAvatar = userSnap.get("photoURL") || userSnap.get("profileImage") || request.auth.token.picture || null;

    let sellerId = "";
    let productTitle = "";
    let inWindow = false;
    try {
      await db().runTransaction(async (t) => {
        const [orderSnap, productSnap, reviewSnap] = await Promise.all([t.get(orderRef), t.get(productRef), t.get(reviewRef)]);
        const order = orderSnap.data();
        if (!order) throw new HttpsError("not-found", "Order not found");
        if (order.buyerId !== uid) throw new HttpsError("permission-denied", "This is not your order");
        if (!REVIEWABLE.includes(order.deliveryStatus)) {
          throw new HttpsError("failed-precondition", "You can review an item once it has been delivered");
        }
        const item = (order.items || []).find((i: {productId?: string}) => i.productId === input.productId);
        if (!item) throw new HttpsError("invalid-argument", "That product isn't in this order");
        if (reviewSnap.exists || order.reviewedItems?.[input.productId]) {
          throw new HttpsError("already-exists", "You've already reviewed this item");
        }

        sellerId = String(order.providerId || "");
        inWindow = order.deliveryStatus === "delivered" && order.paymentStatus === "escrow_held";
        productTitle = String(item.title || productSnap.get("title") || "your product");
        t.set(reviewRef, {
          productId: input.productId,
          productTitle: item.title || productSnap.get("title") || "",
          orderId: input.orderId,
          orderNumber: order.orderNumber || null,
          buyerId: uid,
          buyerName,
          buyerAvatar,
          rating: input.rating,
          title: input.title,
          comment: input.comment,
          images: input.images,
          helpfulCount: 0,
          verifiedPurchase: true,
          createdAt: FieldValue.serverTimestamp(),
        });

        if (productSnap.exists) {
          const count = Number(productSnap.get("reviewCount")) || 0;
          // Older products only kept the rounded average; rebuild their sum from it.
          const sum = Number(productSnap.get("ratingSum") ?? (Number(productSnap.get("rating")) || 0) * count);
          const newSum = sum + input.rating;
          const newCount = count + 1;
          t.update(productRef, {
            ratingSum: newSum,
            reviewCount: newCount,
            rating: Math.round((newSum / newCount) * 10) / 10,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        t.update(orderRef, {[`reviewedItems.${input.productId}`]: true, updatedAt: FieldValue.serverTimestamp()});
      });
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      logger.error("❌ submitProductReview error:", err);
      throw new HttpsError("internal", "Could not save your review");
    }
    if (sellerId) {
      await sendInAppNotificationAndPush(sellerId, {
        title: `⭐ New ${input.rating}-star review`,
        body: `${buyerName} reviewed ${productTitle}${input.title ? `: "${input.title}"` : "."}`,
        category: "order", type: "product_review", link: "/marketplace/products",
        data: {type: "product_review", productId: input.productId, reviewId: reviewRef.id},
      }).catch((e) => logger.warn("Review notification error:", e));
    }
    let released = false;
    if (inWindow && input.rating >= RELEASING_RATING) {
      // The review is saved either way; a failed release is left to the window's own deadline.
      const {releaseAfterReview} = await import("./payments/order-returns.js");
      released = await releaseAfterReview(input.orderId).catch((e) => {
        logger.warn(`Release after review of ${input.orderId} failed; the return window will release it:`, e);
        return false;
      });
    }
    return {success: true, reviewId: reviewRef.id, released};
  }
);
