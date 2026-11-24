// =============================================================================
// Private event access (online meeting link).
//
// events/{id} is readable by any signed-in user, and Firestore rules can't hide
// single fields. The meeting link and joining instructions live in
// events/{id}/private/access instead: the organiser writes it with the event,
// the organiser and admins read it, and ticket holders get it from
// getEventAccess, which checks they hold a ticket.
//
// runIndexBackfill {only: "eventAccess"} moves the link off events created
// before this, and getEventAccess falls back to the old field until it has.
// =============================================================================

import * as admin from "firebase-admin";
import {onCall, HttpsError} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import {verifyAdminAuth} from "./payments/guards.js";

type Data = FirebaseFirestore.DocumentData;

/** Fields that must never stay on the public events doc. */
export const PRIVATE_EVENT_FIELDS = ["virtualJoinUrl", "virtualInstructions"] as const;

/** Ticket statuses that still let someone in. */
const LIVE_TICKET = new Set(["valid", "checked_in"]);

/**
 * @param {string} eventId The event.
 * @param {FirebaseFirestore.Firestore} db Firestore (defaults to the app's).
 * @return {FirebaseFirestore.DocumentReference} events/{id}/private/access.
 */
export function eventAccessRef(eventId: string, db: FirebaseFirestore.Firestore = admin.firestore()): FirebaseFirestore.DocumentReference {
  return db.collection("events").doc(eventId).collection("private").doc("access");
}

/**
 * @param {Data | undefined} data A public event doc.
 * @return {boolean} Whether a private field is still on it.
 */
export function hasPrivateEventFields(data: Data | undefined): boolean {
  return !!data && PRIVATE_EVENT_FIELDS.some((f) => f in data);
}

/**
 * Move the meeting link and instructions off the public event doc into the
 * private one. A value already on the private doc wins (it's the newer one).
 * @param {string} eventId The event.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @return {Promise<boolean>} Whether anything was moved.
 */
export async function moveEventPrivateFields(eventId: string, db: FirebaseFirestore.Firestore = admin.firestore()): Promise<boolean> {
  const eventRef = db.collection("events").doc(eventId);
  const privRef = eventAccessRef(eventId, db);
  return db.runTransaction(async (t) => {
    const [pub, priv] = await Promise.all([t.get(eventRef), t.get(privRef)]);
    const data = pub.data();
    if (!pub.exists || !hasPrivateEventFields(data)) return false;
    const existing = priv.data() || {};
    const moved: Data = {};
    const cleared: Data = {};
    for (const f of PRIVATE_EVENT_FIELDS) {
      if (!(f in data!)) continue;
      cleared[f] = admin.firestore.FieldValue.delete();
      const value = data![f];
      if (typeof value === "string" && value.trim() && !existing[f]) moved[f] = value.trim();
    }
    if (Object.keys(moved).length) t.set(privRef, {...moved, updatedAt: admin.firestore.FieldValue.serverTimestamp()}, {merge: true});
    t.update(eventRef, cleared);
    return true;
  });
}

export interface EventAccess {
  joinUrl: string;
  instructions: string;
  platform: string;
}

/**
 * The access details a caller may see, or why not.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @param {string} eventId The event.
 * @param {string} uid The caller.
 * @param {boolean} isAdmin Whether the caller is an admin.
 * @return {Promise<EventAccess>} The link and instructions ("" when the organiser set none).
 */
export async function eventAccessFor(db: FirebaseFirestore.Firestore, eventId: string, uid: string, isAdmin: boolean): Promise<EventAccess> {
  const eventSnap = await db.collection("events").doc(eventId).get();
  if (!eventSnap.exists) throw new HttpsError("not-found", "Event not found");
  const event = eventSnap.data()!;
  const isOrganiser = event.providerId === uid || event.userId === uid;

  if (!isOrganiser && !isAdmin) {
    if (event.status === "cancelled") throw new HttpsError("failed-precondition", "This event was cancelled.");
    const tickets = await db.collection("eventTickets")
      .where("eventId", "==", eventId)
      .where("userId", "==", uid)
      .limit(20)
      .get();
    if (!tickets.docs.some((d) => LIVE_TICKET.has(String(d.data().status || "valid")))) {
      throw new HttpsError("permission-denied", "Only ticket holders can see how to join this event.");
    }
  }

  const priv = (await eventAccessRef(eventId, db).get()).data() || {};
  // Until the backfill has run, an older event still has the link on the public doc.
  const pick = (f: typeof PRIVATE_EVENT_FIELDS[number]) =>
    String(priv[f] || (typeof event[f] === "string" ? event[f] : "") || "").trim();
  return {joinUrl: pick("virtualJoinUrl"), instructions: pick("virtualInstructions"), platform: String(event.virtualPlatform || "")};
}

/**
 * The meeting link and joining instructions for an online event, for its
 * ticket holders, its organiser and admins.
 */
export const getEventAccess = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in to see how to join this event.");
    const eventId = request.data?.eventId;
    if (typeof eventId !== "string" || !eventId.trim()) throw new HttpsError("invalid-argument", "Missing eventId");
    try {
      return await eventAccessFor(admin.firestore(), eventId.trim(), request.auth.uid, await verifyAdminAuth(request));
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      logger.error("❌ getEventAccess error:", e);
      throw new HttpsError("internal", "Could not load the event's joining details. Please try again.");
    }
  }
);

/**
 * Move the link off every existing event that still has it on the public doc.
 * @return {Promise<{scanned: number, moved: number}>} What was done.
 */
export async function backfillEventAccess(): Promise<{scanned: number; moved: number}> {
  const db = admin.firestore();
  let scanned = 0;
  let moved = 0;
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  for (;;) {
    let q = db.collection("events").orderBy(admin.firestore.FieldPath.documentId()).limit(300);
    if (last) q = q.startAfter(last);
    const page = await q.get();
    if (page.empty) break;
    for (const doc of page.docs) {
      scanned++;
      if (!hasPrivateEventFields(doc.data())) continue;
      try {
        if (await moveEventPrivateFields(doc.id, db)) moved++;
      } catch (e) {
        logger.error(`Backfill eventAccess events/${doc.id} failed:`, e);
      }
    }
    last = page.docs[page.docs.length - 1];
    if (page.size < 300) break;
  }
  return {scanned, moved};
}
