// Account deletion on request (BUG-069), following the Nigeria Data Protection Act 2023:
// a person can ask for their personal data to be erased; we acknowledge the request, act on it
// without undue delay (here: within 30 days), keep only what the law requires us to keep, and
// tell them the outcome.
//
//  1. requestAccountDeletion (the person, either app): records account_deletion_requests/{uid},
//     emails an acknowledgement, alerts admins. The app then signs them out.
//  2. processAccountDeletion (an admin): "complete" erases the personal data once nothing is
//     left to settle (wallet empty, no order or withdrawal in progress); "reject" says why it
//     can't be done yet. Either way the person is emailed.
//
// What completing erases: the sign-in account; the profile (name, email, phone, address,
// location, photo, bio); the public profile and service/expert profiles; ID (KYC) documents
// and their files; saved bank accounts; profile and cover photos. Listings are taken down.
// What it keeps: payment, order, ledger and withdrawal records, which financial and tax law
// require us to keep; the copies of the person's details on orders (names, phone, address,
// photo) are cleared, so the records refer to them only by an id that no longer leads to them.
import {onCall, HttpsError} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import {FieldValue, Timestamp, getFirestore} from "firebase-admin/firestore";
import {getAuth} from "firebase-admin/auth";
import {getStorage} from "firebase-admin/storage";
import {verifyAdminAuth} from "./payments/guards.js";
import {raiseAlert} from "./payments/alerts.js";
import {getAccountBalanceKobo, providerPendingAccount, promoterPendingAccount, userWalletAccount} from "./payments/ledger/index.js";
import {buildBaseEmail, emailDetails, emailNote, emailP, escapeHtml, sendMailWithRetry} from "./shared/email.js";

export const DELETION_REQUESTS = "account_deletion_requests";
/** How long we give ourselves to act on a request. */
export const DELETION_DAYS = 30;
const FINAL_WITHDRAWAL = ["completed", "failed", "rejected", "reversed", "cancelled"];

const db = () => getFirestore();
const when = (t: Timestamp) => t.toDate().toLocaleDateString("en-NG", {day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos"});

/**
 * Send one of the deletion emails straight away (the profile may be erased before a queued
 * email would be rendered).
 * @param {string} to The address.
 * @param {string} subject The subject.
 * @param {string} title The headline.
 * @param {string} bodyHtml Trusted markup.
 */
async function mail(to: string, subject: string, title: string, bodyHtml: string): Promise<void> {
  if (!to) return;
  try {
    await sendMailWithRetry({from: "EazyBuka <eazybuka@gmail.com>", to, subject, html: buildBaseEmail({preheader: title, headerTitle: title, bodyHtml})});
  } catch (err) {
    logger.error(`❌ Account deletion email "${subject}" to ${to} failed:`, err);
  }
}

/**
 * What has to be settled before an account can be erased: money still held for the person, or
 * an order or withdrawal still in progress. Empty when it can go ahead.
 * @param {string} uid The account.
 * @return {Promise<string[]>} One plain sentence per blocker.
 */
export async function deletionBlockers(uid: string): Promise<string[]> {
  const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;
  const blockers: string[] = [];
  const [wallet, providerHeld, promoterHeld] = await Promise.all([
    getAccountBalanceKobo(db(), userWalletAccount(uid)),
    getAccountBalanceKobo(db(), providerPendingAccount(uid)),
    getAccountBalanceKobo(db(), promoterPendingAccount(uid)),
  ]);
  if (wallet > 0) blockers.push(`Wallet balance of ${naira(wallet)} to pay out or refund`);
  if (providerHeld + promoterHeld > 0) blockers.push(`Earnings of ${naira(providerHeld + promoterHeld)} still on hold`);
  const [withdrawals, bought, sold, booked, expertFor] = await Promise.all([
    db().collection("withdrawals").where("userId", "==", uid).get(),
    db().collection("product_orders").where("buyerId", "==", uid).where("paymentStatus", "==", "escrow_held").get(),
    db().collection("product_orders").where("providerId", "==", uid).where("paymentStatus", "==", "escrow_held").get(),
    db().collection("orders").where("userId", "==", uid).get(),
    db().collection("orders").where("expertId", "==", uid).get(),
  ]);
  const openWithdrawals = withdrawals.docs.filter((d) => !FINAL_WITHDRAWAL.includes(String(d.data().status)));
  if (openWithdrawals.length) blockers.push(`${openWithdrawals.length} withdrawal(s) still in progress`);
  if (bought.size + sold.size) blockers.push(`${bought.size + sold.size} marketplace order(s) still in escrow`);
  const settled = ["completed", "approved", "refunded", "cancelled", "cancelled_by_client", "cancelled_client_no_show", "cancelled_provider_no_show"];
  const openBookings = [...booked.docs, ...expertFor.docs].filter((d) => d.data().paymentStatus === "paid" && !settled.includes(String(d.data().orderStatus)));
  if (openBookings.length) blockers.push(`${openBookings.length} booking(s) not yet finished`);
  return blockers;
}

export const requestAccountDeletion = onCall(
  {region: "us-central1", cors: true, secrets: ["EMAIL_PASSWORD"]},
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Please sign in again to delete your account");
    const reason = typeof request.data?.reason === "string" ? request.data.reason.trim().slice(0, 300) : "";
    const ref = db().collection(DELETION_REQUESTS).doc(uid);
    const existing = (await ref.get()).data();
    if (existing?.status === "pending") {
      return {status: "pending", respondBy: (existing.respondBy as Timestamp).toMillis()};
    }
    const user = (await db().collection("users").doc(uid).get()).data() || {};
    const email = String(user.email || request.auth?.token.email || "");
    const respondBy = Timestamp.fromMillis(Date.now() + DELETION_DAYS * 24 * 60 * 60 * 1000);
    await ref.set({
      uid, email, role: user.role || "client", reason: reason || null, status: "pending",
      requestedAt: FieldValue.serverTimestamp(), respondBy, decidedAt: null, decidedBy: null, note: null,
    });
    await db().collection("users").doc(uid).set({deletionRequested: true, deletionRequestedAt: FieldValue.serverTimestamp()}, {merge: true});
    await raiseAlert(db(), {
      kind: "account_deletion", key: uid,
      subject: "Account deletion requested",
      message: `${email || uid} asked for their account to be deleted. Settle anything outstanding and complete it in the admin app (Account deletions) by ${when(respondBy)}.`,
      details: {uid, reason: reason || null},
    }).catch((err) => logger.error("❌ Could not raise the deletion alert:", err));
    const name = escapeHtml(String(user.firstName || "there"));
    await mail(email, "We've received your request to delete your account", "We've received your request",
      emailP(`Hi ${name},`) +
      emailP(`We've received your request to delete your EazyBuka account. We'll complete it by <strong style="color:#111827;">${when(respondBy)}</strong> and email you when it's done.`) +
      emailP("Before we do, we'll settle anything outstanding, such as money in your wallet or an order in progress, and contact you if we need anything from you.") +
      emailP("When your account is deleted, we erase your personal details: your name, contact details, address, photos, ID documents and saved bank accounts. The law requires us to keep records of payments and orders; we keep them without your personal details.") +
      emailNote("Changed your mind, or didn't ask for this? Reply to this email or contact support before that date and we'll stop it."));
    logger.log(`🗑️ Account deletion requested by ${uid}`);
    return {status: "pending", respondBy: respondBy.toMillis()};
  }
);

/**
 * Erase the personal data of an account. Payment, order, ledger and withdrawal records stay
 * (financial and tax law), referring only to the uid.
 * @param {string} uid The account.
 */
async function erasePersonalData(uid: string): Promise<void> {
  const batch = db().batch();
  batch.set(db().collection("users").doc(uid), {
    deleted: true, deletedAt: FieldValue.serverTimestamp(),
    firstName: "Deleted", lastName: "user", fullName: FieldValue.delete(), displayName: FieldValue.delete(),
    email: FieldValue.delete(), phoneNumber: FieldValue.delete(), phone: FieldValue.delete(),
    address: FieldValue.delete(), street: FieldValue.delete(), city: FieldValue.delete(), state: FieldValue.delete(),
    location: FieldValue.delete(), locationGeohash: FieldValue.delete(), photoURL: FieldValue.delete(),
    profileImage: FieldValue.delete(), coverImage: FieldValue.delete(), publicBio: FieldValue.delete(),
    storeName: FieldValue.delete(), fcmToken: FieldValue.delete(), dateOfBirth: FieldValue.delete(),
    deletionRequested: FieldValue.delete(),
  }, {merge: true});
  for (const c of ["publicProfiles", "services", "field-experts"]) batch.delete(db().collection(c).doc(uid));
  await batch.commit();

  const removeAll = async (snap: FirebaseFirestore.QuerySnapshot) => {
    for (const d of snap.docs) await d.ref.delete();
  };
  await removeAll(await db().collection("wallets").doc(uid).collection("bankAccounts").get());
  await removeAll(await db().collection("verification").where("userId", "==", uid).get());
  // Listings come down; the products stay as records of past orders.
  const products = await db().collection("products").where("providerId", "==", uid).get();
  for (const d of products.docs) await d.ref.update({status: "archived", archivedReason: "account_deleted"});

  // Orders are kept as records, but the copies of this person's details on them are not:
  // names become "Deleted user"; phone, email, photo, bio, address and location go.
  const scrub = async (collection: string, field: string, roles: string[]) => {
    const snap = await db().collection(collection).where(field, "==", uid).get();
    for (const d of snap.docs) {
      const data = d.data();
      const patch: Record<string, unknown> = {};
      for (const key of Object.keys(data)) {
        const role = roles.find((r) => key.startsWith(r));
        if (!role) continue;
        const rest = key.slice(role.length);
        if (/^(Name|FullName|DisplayName)$/.test(rest)) patch[key] = "Deleted user";
        else if (/^(Phone|PhoneNumber|Email|ProfileImage|Photo|PhotoURL|Bio|Address|Location)$/.test(rest)) patch[key] = FieldValue.delete();
      }
      if (collection === "product_orders" && field === "buyerId" && data.shippingAddress) {
        patch.shippingAddress = {city: data.shippingAddress.city || null, state: data.shippingAddress.state || null};
      }
      if (Object.keys(patch).length) await d.ref.update(patch);
    }
  };
  await scrub("orders", "userId", ["user", "client", "customer"]);
  await scrub("orders", "expertId", ["expert", "provider"]);
  await scrub("orders", "providerId", ["expert", "provider"]);
  await scrub("product_orders", "buyerId", ["buyer", "customer"]);
  await scrub("product_orders", "providerId", ["seller", "provider", "store"]);

  // Photos and ID documents. A storage failure is logged for a person to clear up by hand,
  // rather than leaving the account half deleted.
  try {
    const bucket = getStorage().bucket();
    for (const prefix of [`users/${uid}/`, `verification/${uid}/`, `kyc/${uid}/`]) {
      await bucket.deleteFiles({prefix}).catch((err) => logger.error(`❌ Could not delete ${prefix} for a deleted account:`, err?.message || err));
    }
  } catch (err) {
    logger.error(`❌ No storage bucket to clear for deleted account ${uid}:`, (err as Error)?.message || err);
  }
  await getAuth().deleteUser(uid).catch((err) => {
    if (err?.code !== "auth/user-not-found") throw err;
  });
}

export const processAccountDeletion = onCall(
  {region: "us-central1", cors: true, secrets: ["EMAIL_PASSWORD"], timeoutSeconds: 120},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in");
    if (!(await verifyAdminAuth(request))) throw new HttpsError("permission-denied", "Admins only");
    const {uid, action, note} = request.data || {};
    if (typeof uid !== "string" || !uid || !["complete", "reject"].includes(action)) {
      throw new HttpsError("invalid-argument", "Give the account and complete or reject");
    }
    const ref = db().collection(DELETION_REQUESTS).doc(uid);
    const req = (await ref.get()).data();
    if (!req) throw new HttpsError("not-found", "No deletion request for this account");
    if (req.status !== "pending") throw new HttpsError("failed-precondition", `This request is already ${req.status}`);
    const admin = request.auth!.uid;
    const email = String(req.email || "");

    if (action === "reject") {
      const reason = typeof note === "string" ? note.trim().slice(0, 500) : "";
      if (!reason) throw new HttpsError("invalid-argument", "Say why, so we can tell the person");
      await ref.update({status: "rejected", note: reason, decidedAt: FieldValue.serverTimestamp(), decidedBy: admin});
      await db().collection("users").doc(uid).set({deletionRequested: false}, {merge: true});
      await mail(email, "About your request to delete your account", "We couldn't delete your account yet",
        emailP("We looked at your request to delete your EazyBuka account, and we can't complete it yet, for this reason:") +
        emailNote(escapeHtml(reason)) +
        emailP("Your account is still active. Once this is sorted, you can ask again from Settings, or reply to this email."));
      return {status: "rejected"};
    }

    const blockers = await deletionBlockers(uid);
    if (blockers.length) {
      throw new HttpsError("failed-precondition", `Settle these first: ${blockers.join("; ")}`, {blockers});
    }
    // Tell them before the address is erased.
    await mail(email, "Your EazyBuka account has been deleted", "Your account has been deleted",
      emailP("As you asked, we've deleted your EazyBuka account and erased your personal details.") +
      emailDetails([["Requested", req.requestedAt ? when(req.requestedAt as Timestamp) : "—"], ["Deleted", when(Timestamp.now())]]) +
      emailP("The law requires us to keep records of your past payments and orders; we keep them without your personal details. This is the last email you'll get from us.") +
      emailNote("Thank you for using EazyBuka. You're welcome back any time with a new account."));
    await erasePersonalData(uid);
    await ref.update({status: "completed", email: null, decidedAt: FieldValue.serverTimestamp(), decidedBy: admin, note: typeof note === "string" ? note.slice(0, 500) : null});
    logger.log(`🗑️ Account ${uid} deleted by ${admin}`);
    return {status: "completed"};
  }
);

/**
 * The open requests with what still blocks each, for the admin page.
 */
export const listAccountDeletions = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in");
    if (!(await verifyAdminAuth(request))) throw new HttpsError("permission-denied", "Admins only");
    const snap = await db().collection(DELETION_REQUESTS).orderBy("requestedAt", "desc").limit(100).get();
    const rows = await Promise.all(snap.docs.map(async (d) => {
      const r = d.data();
      return {
        uid: d.id, email: r.email || null, role: r.role || null, reason: r.reason || null, status: r.status, note: r.note || null,
        requestedAt: (r.requestedAt as Timestamp | null)?.toMillis() ?? null,
        respondBy: (r.respondBy as Timestamp | null)?.toMillis() ?? null,
        blockers: r.status === "pending" ? await deletionBlockers(d.id) : [],
      };
    }));
    return {requests: rows};
  }
);
