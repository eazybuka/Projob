// =============================================================================
// CONVERSATIONS — chat threads are created and joined only here (BUG-026/027).
//
// The apps used to create threads and "heal" their participant lists themselves,
// and the rules let anyone add themselves to a thread whose id they knew (thread
// ids are request/order ids, and marketplace ids are market_<uid>_<uid>), so any
// signed-in user could read anyone's chat. Now:
//   - conversations/{id} is created only by openConversation (and by Cloud
//     Functions such as consultation fulfilment), with the parties worked out on
//     the server and display names taken from server-side records;
//   - a thread's existing parties can be (re)added by openConversation, nobody else;
//   - clients only update lastMessage/lastMessageAt/lastSenderId/readBy/updatedAt.
//
// Who may start a thread:
//   market_<a>_<b>  a buyer and a seller (someone with a public profile), or a
//                   seller and someone who has ordered from them;
//   <request/order> the client and the expert/provider on that consultation
//                   request, service request or order.
// =============================================================================

import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {HttpsError, onCall} from "firebase-functions/https";

const db = () => admin.firestore();
const ID_PATTERN = /^[A-Za-z0-9_-]{1,160}$/;

interface Parties {
  userId: string;
  expertId: string;
  orderId: string | null;
  requestId: string;
  userName: string;
  userProfileImage: string;
  expertName: string;
  expertProfileImage: string;
  title: string;
}

/**
 * The expected id of the marketplace thread between two people.
 * @param {string} a One person.
 * @param {string} b The other.
 * @return {string} market_<uid>_<uid>, uids sorted.
 */
export function marketThreadId(a: string, b: string): string {
  return `market_${[a, b].sort().join("_")}`;
}

/**
 * A short display string from untrusted input.
 * @param {unknown} v The value.
 * @param {number} max Longest allowed.
 * @return {string} Trimmed text.
 */
function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/**
 * A person's display name and photo from their private profile (server-side only).
 * @param {string} uid The person.
 * @return {Promise<{name: string, photo: string}>} Name and photo.
 */
async function personOf(uid: string): Promise<{name: string; photo: string}> {
  const u = (await db().collection("users").doc(uid).get()).data() || {};
  const name = `${u.firstName || ""} ${u.lastName || ""}`.trim() || u.userName || u.fullName || u.businessName || "";
  return {name, photo: u.profileImage || u.photoURL || ""};
}

/**
 * The parties to a marketplace thread, if the caller may start it.
 * @param {string} caller The caller.
 * @param {string} other The person they want to message.
 * @param {string} title An optional thread title (e.g. "Inquiry: Bag").
 * @return {Promise<Parties>} The parties.
 */
async function marketParties(caller: string, other: string, title: string): Promise<Parties> {
  const [otherPublic, callerPublic] = await Promise.all([
    db().collection("publicProfiles").doc(other).get(),
    db().collection("publicProfiles").doc(caller).get(),
  ]);
  let buyer: string;
  let seller: string;
  if (otherPublic.exists) {
    buyer = caller;
    seller = other;
  } else if (callerPublic.exists) {
    // A seller may write to someone who has ordered from them.
    const ordered = await db().collection("product_orders")
      .where("buyerId", "==", other).where("providerId", "==", caller).limit(1).get();
    if (ordered.empty) throw new HttpsError("permission-denied", "You can message a customer once they've ordered from you.");
    buyer = other;
    seller = caller;
  } else {
    throw new HttpsError("permission-denied", "You can only message sellers here.");
  }
  const sellerPublic = (seller === other ? otherPublic : callerPublic).data() || {};
  const buyerInfo = await personOf(buyer);
  const sellerName = text(sellerPublic.displayName, 80) || "Seller";
  return {
    userId: buyer,
    expertId: seller,
    orderId: null,
    requestId: marketThreadId(buyer, seller),
    userName: buyerInfo.name || "Customer",
    userProfileImage: buyerInfo.photo,
    expertName: sellerName,
    expertProfileImage: text(sellerPublic.photoURL, 1024),
    title: title || `Marketplace: ${sellerName}`,
  };
}

/**
 * The parties to a consultation/service thread, keyed by a request or order id.
 * @param {string} id The thread id (request id or order id).
 * @return {Promise<Parties | null>} The parties, or null if nothing matches.
 */
async function bookingParties(id: string): Promise<Parties | null> {
  const [consult, service, order] = await Promise.all([
    db().collection("consultationRequests").doc(id).get(),
    db().collection("serviceRequests").doc(id).get(),
    db().collection("orders").doc(id).get(),
  ]);
  let o = order.exists ? order : null;
  if (!o) {
    const byRequest = await db().collection("orders").where("requestId", "==", id).limit(1).get();
    o = byRequest.empty ? null : byRequest.docs[0];
  }
  const od = o?.data() || {};
  const req = (consult.exists ? consult : service.exists ? service : null)?.data() || {};
  const userId = String(od.userId || req.userId || "");
  const expertId = String(od.expertId || od.providerId || req.acceptedBy || "");
  if (!userId || !expertId) return null;
  return {
    userId,
    expertId,
    orderId: o ? o.id : null,
    requestId: String(od.requestId || id),
    userName: text(od.userName || req.userName, 80) || "Client",
    userProfileImage: text(od.userProfileImage || "", 1024),
    expertName: text(od.expertName || od.providerName || req.acceptedByName, 80) || "Specialist",
    expertProfileImage: text(od.expertProfileImage || od.providerProfileImage || req.acceptedByProfileImage || "", 1024),
    title: text(od.consultationName || od.service?.serviceName || req.expertiseType || req.serviceName, 120) || "Consultation",
  };
}

/**
 * Whether `uid` is one of the two parties a thread was created for (or of its order).
 * @param {FirebaseFirestore.DocumentData} c The thread.
 * @param {string} uid The person.
 * @return {Promise<boolean>} True for a party.
 */
async function isParty(c: FirebaseFirestore.DocumentData, uid: string): Promise<boolean> {
  if ([c.userId, c.expertId, c.providerId].includes(uid)) return true;
  if (!c.orderId) return false;
  const o = (await db().collection("orders").doc(String(c.orderId)).get()).data();
  return !!o && [o.userId, o.providerId, o.expertId].includes(uid);
}

/**
 * Open (create or join) a chat thread. Returns the thread id the app should listen to.
 */
export const openConversation = onCall({region: "us-central1"}, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in to send messages.");
  const caller = request.auth.uid;
  const id = String(request.data?.conversationId || "");
  if (!ID_PATTERN.test(id)) throw new HttpsError("invalid-argument", "This conversation link isn't valid.");
  const ref = db().collection("conversations").doc(id);

  const existing = await ref.get();
  if (existing.exists) {
    const c = existing.data() || {};
    const participants: string[] = Array.isArray(c.participants) ? c.participants : [];
    if (participants.includes(caller)) return {conversationId: id, created: false};
    if (!(await isParty(c, caller))) throw new HttpsError("permission-denied", "You're not part of this conversation.");
    // A party missing from the list (older threads): add them, and only them.
    await ref.update({participants: admin.firestore.FieldValue.arrayUnion(caller), updatedAt: admin.firestore.FieldValue.serverTimestamp()});
    return {conversationId: id, created: false};
  }

  let parties: Parties | null;
  if (id.startsWith("market_")) {
    const other = String(request.data?.recipientId || "");
    if (!other || other === caller || id !== marketThreadId(caller, other)) {
      throw new HttpsError("invalid-argument", "This conversation link isn't valid.");
    }
    parties = await marketParties(caller, other, text(request.data?.title, 120));
  } else {
    parties = await bookingParties(id);
    if (!parties) throw new HttpsError("not-found", "We couldn't find the booking for this conversation.");
    if (caller !== parties.userId && caller !== parties.expertId) {
      throw new HttpsError("permission-denied", "You're not part of this booking.");
    }
  }

  const now = admin.firestore.FieldValue.serverTimestamp();
  try {
    await ref.create({
      ...parties,
      participants: [parties.userId, parties.expertId],
      lastMessage: "",
      lastMessageAt: null,
      lastSenderId: "",
      readBy: [],
      createdAt: now,
      updatedAt: now,
    });
  } catch (err) {
    // Created a moment ago by the other party or by fulfilment: fine, it's the same thread.
    if ((err as {code?: number}).code !== 6) throw err;
  }
  logger.log(`💬 Conversation ${id} opened by ${caller}`);
  return {conversationId: id, created: true};
});
