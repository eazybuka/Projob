// =============================================================================
// Private expert data.
//
// field-experts/{uid} is the expert's public profile: any signed-in user, and
// guests for verified experts, can read it, and Firestore rules can't hide
// single fields. Anything private lives in field-experts/{uid}/private/profile
// instead (owner and admins read it; only the backend writes it).
//
// onFieldExpertIndexed moves any private field that still lands on the public
// doc (old code, old app builds), and runIndexBackfill {only: "expertPrivate"}
// cleans existing docs.
// =============================================================================

import * as admin from "firebase-admin";

type Data = FirebaseFirestore.DocumentData;

/** Fields that must never stay on the public field-experts doc. */
export const PRIVATE_EXPERT_FIELDS = [
  // Client name, address, phone and amount paid per booking.
  "upcomingConsultations",
  "pendingConsultationRequests",
  // The expert's own contact and documents.
  "phoneNumber",
  "certifications",
  "verificationDocId",
  // Earnings and old always-empty queues.
  "amountEarned",
  "bookings",
  "completedConsultations",
  "upcomingExams",
  "completedExams",
] as const;

/**
 * The private doc for an expert.
 * @param {string} uid The expert.
 * @param {FirebaseFirestore.Firestore} db Firestore (defaults to the app's).
 * @return {FirebaseFirestore.DocumentReference} field-experts/{uid}/private/profile.
 */
export function expertPrivateRef(uid: string, db: FirebaseFirestore.Firestore = admin.firestore()): FirebaseFirestore.DocumentReference {
  return db.collection("field-experts").doc(uid).collection("private").doc("profile");
}

/**
 * An expert's booked consultations (for the double-booking check): the private
 * doc, plus any still on the public doc until the backfill has moved them.
 * @param {string} uid The expert.
 * @param {FirebaseFirestore.Firestore} db Firestore.
 * @return {Promise<Data[]>} The bookings.
 */
export async function expertUpcomingConsultations(uid: string, db: FirebaseFirestore.Firestore = admin.firestore()): Promise<Data[]> {
  const [priv, pub] = await Promise.all([expertPrivateRef(uid, db).get(), db.collection("field-experts").doc(uid).get()]);
  const fromPrivate = priv.data()?.upcomingConsultations;
  const fromPublic = pub.data()?.upcomingConsultations;
  return mergeEntries(Array.isArray(fromPrivate) ? fromPrivate : [], Array.isArray(fromPublic) ? fromPublic : []) as Data[];
}

/**
 * A stable key for an array entry, so moving the same entry twice keeps one copy.
 * @param {unknown} entry The array entry.
 * @return {string} Its key.
 */
function entryKey(entry: unknown): string {
  if (entry && typeof entry === "object") {
    const e = entry as Data;
    const id = e.bookingId || e.requestId || e.id;
    if (id) return `id:${String(id)}`;
  }
  return `json:${JSON.stringify(entry)}`;
}

/**
 * Combine two arrays, keeping the first copy of each entry (by entryKey).
 * @param {unknown[]} existing What the private doc has.
 * @param {unknown[]} incoming What is moving in.
 * @return {unknown[]} The merged list.
 */
export function mergeEntries(existing: unknown[], incoming: unknown[]): unknown[] {
  const seen = new Set(existing.map(entryKey));
  const out = [...existing];
  for (const entry of incoming) {
    const key = entryKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

/**
 * True when the public doc still carries a private field.
 * @param {Data} publicData The field-experts doc.
 * @return {boolean} Whether anything must move.
 */
export function hasPrivateFields(publicData: Data): boolean {
  return PRIVATE_EXPERT_FIELDS.some((f) => publicData[f] !== undefined);
}

/**
 * What to write when moving private fields off a public doc.
 * Arrays are merged into what the private doc already has; any other value on
 * the public doc is the newer one (approval just wrote it) and replaces it.
 * Empty arrays and a zero amountEarned (old seeds) are simply dropped.
 * @param {Data} publicData The public doc.
 * @param {Data} privateData The private doc (or {}).
 * @return {{privateUpdate: Data, publicDeletes: string[]}} The writes.
 */
export function planPrivateMove(publicData: Data, privateData: Data): {privateUpdate: Data; publicDeletes: string[]} {
  const privateUpdate: Data = {};
  const publicDeletes: string[] = [];
  for (const field of PRIVATE_EXPERT_FIELDS) {
    const value = publicData[field];
    if (value === undefined) continue;
    publicDeletes.push(field);
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      const existing = Array.isArray(privateData[field]) ? privateData[field] : [];
      privateUpdate[field] = mergeEntries(existing, value);
    } else if (field === "amountEarned" && !Number(value)) {
      continue;
    } else if (value !== null) {
      privateUpdate[field] = value;
    }
  }
  return {privateUpdate, publicDeletes};
}

/**
 * Move every private field off field-experts/{uid} into its private doc, in
 * one transaction so a booking written meanwhile is never lost.
 * @param {string} uid The expert.
 * @return {Promise<boolean>} Whether anything moved.
 */
export async function moveExpertPrivateFields(uid: string): Promise<boolean> {
  const db = admin.firestore();
  const publicRef = db.collection("field-experts").doc(uid);
  const privateRef = expertPrivateRef(uid, db);
  return db.runTransaction(async (tx) => {
    const [pub, priv] = await Promise.all([tx.get(publicRef), tx.get(privateRef)]);
    if (!pub.exists || !hasPrivateFields(pub.data() || {})) return false;
    const {privateUpdate, publicDeletes} = planPrivateMove(pub.data() || {}, priv.data() || {});
    if (Object.keys(privateUpdate).length > 0) {
      tx.set(privateRef, {...privateUpdate, updatedAt: admin.firestore.FieldValue.serverTimestamp()}, {merge: true});
    }
    tx.update(publicRef, Object.fromEntries(publicDeletes.map((f) => [f, admin.firestore.FieldValue.delete()])));
    return true;
  });
}

/**
 * Split an update meant for field-experts/{uid} into its public part and its
 * private part. The public part also deletes those private fields, so an
 * older copy on the profile goes in the same write.
 * @param {Data} update The combined update.
 * @return {{publicPart: Data, privatePart: Data}} The two writes.
 */
export function splitExpertUpdate(update: Data): {publicPart: Data; privatePart: Data} {
  const publicPart: Data = {};
  const privatePart: Data = {};
  const isPrivate = new Set<string>(PRIVATE_EXPERT_FIELDS);
  for (const [key, value] of Object.entries(update)) {
    (isPrivate.has(key) ? privatePart : publicPart)[key] = value;
  }
  for (const key of Object.keys(privatePart)) publicPart[key] = admin.firestore.FieldValue.delete();
  return {publicPart, privatePart};
}
