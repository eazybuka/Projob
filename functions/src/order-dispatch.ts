// The seller marks a marketplace order dispatched from the seller app (a direct write to
// product_orders). Nothing told the buyer, although the seller app says "Buyer has been
// notified" (J-16). This trigger tells them in the app, by push and by email, with the courier
// and tracking details, and reminds them to hand over the delivery PIN only once they have the
// items. The PIN itself is never emailed.
import {onDocumentUpdated} from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";
import {sendInAppNotificationAndPush} from "./shared/notifications.js";
import {naira, sendUserEmail} from "./shared/email.js";

export const notifyBuyerOnDispatch = onDocumentUpdated(
  {document: "product_orders/{orderId}", region: "us-central1"},
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after || before.deliveryStatus === "dispatched" || after.deliveryStatus !== "dispatched") return;
    if (after.paymentStatus !== "escrow_held") return; // only paid orders on their way
    const orderId = event.params.orderId;
    const buyerId = String(after.buyerId || "");
    if (!buyerId) return;
    const t = (after.trackingInfo || {}) as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 120) : "");
    const eta = text(t.estimatedDeliveryDate);
    const details: Array<[string, string]> = [["Order", `#${after.orderNumber || orderId.slice(-6).toUpperCase()}`], ["Seller", text(after.providerName) || "Seller"]];
    if (text(t.courierName)) details.push(["Courier", text(t.courierName)]);
    if (text(t.trackingNumber)) details.push(["Tracking number", text(t.trackingNumber)]);
    if (text(t.riderName)) details.push(["Rider", [text(t.riderName), text(t.riderPhone)].filter(Boolean).join(" · ")]);
    if (eta) details.push(["Expected", eta]);
    details.push(["Order total", naira(Number(after.totalAmount) || 0)]);
    try {
      await sendInAppNotificationAndPush(buyerId, {
        title: "🚚 Your order is on its way",
        body: `${text(after.providerName) || "The seller"} has dispatched order #${after.orderNumber || ""}. Give your delivery PIN only once you have the items.`,
        category: "order", type: "marketplace_order_dispatched", link: `/order/product/${orderId}`,
        data: {type: "marketplace_order_dispatched", orderId},
      });
    } catch (e) {
      logger.warn(`Dispatch notice for ${orderId} failed:`, e);
    }
    await sendUserEmail(buyerId, {
      subject: `Your order #${after.orderNumber || ""} is on its way`,
      title: "Your order is on its way",
      emoji: "",
      paragraphs: [
        `${text(after.providerName) || "The seller"} has dispatched your order.`,
        "When it arrives, check the items first, then give the rider your delivery PIN (it's in My Orders). Your payment stays in escrow until then.",
      ],
      details,
      cta: {label: "Track my order", path: `/order/product/${orderId}`, app: "user"},
    });
  }
);
