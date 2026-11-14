#!/usr/bin/env node
// QA test accounts for end-to-end testing (plan §2.3), on production until staging is
// finished. Every account has a uid starting "qa-" and email eazybuka+qa-…@gmail.com (any
// email they trigger lands in the eazybuka@gmail.com inbox), so they and their data are easy
// to find and remove before launch.
//
//   node functions/scripts/qa-accounts.cjs create           # create or refresh; writes e2e/.qa-accounts.json
//   node functions/scripts/qa-accounts.cjs list
//   node functions/scripts/qa-accounts.cjs cleanup          # dry run: shows what would be deleted
//   node functions/scripts/qa-accounts.cjs cleanup --yes    # deletes the accounts and their data
//   add --project <id> for another project (default: .firebaserc default)
//
// Uses your gcloud sign-in (see admin-app.cjs). Passwords are random and saved only to the
// git-ignored e2e/.qa-accounts.json, which the Playwright tests read.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const {adminApp} = require("./admin-app.cjs");

const admin = adminApp();
const db = admin.firestore();
const now = () => admin.firestore.FieldValue.serverTimestamp();
const CREDENTIALS = path.join(__dirname, "../../e2e/.qa-accounts.json");
// An existing catalogue field, so the QA expert can be matched and booked like a real one.
const EXPERT_FIELD = {id: "7inDo5RbNFjQoDtgDqiy", name: "hairstyle"};

const ACCOUNTS = [
  {uid: "qa-customer", firstName: "QA", lastName: "Customer", role: "client"},
  {uid: "qa-customer-2", firstName: "QA", lastName: "Customer Two", role: "client"},
  {uid: "qa-seller", firstName: "QA", lastName: "Seller", role: "provider", seller: true},
  {uid: "qa-expert", firstName: "QA", lastName: "Expert", role: "provider", expert: true},
  {uid: "qa-promoter", firstName: "QA", lastName: "Promoter", role: "client", promoter: true},
  {uid: "qa-admin", firstName: "QA", lastName: "Admin", role: "client", admin: true},
  {uid: "qa-admin-2", firstName: "QA", lastName: "Admin Two", role: "client", admin: true},
];
const emailOf = (uid) => `eazybuka+${uid}@gmail.com`;

/** @return {string} A random password that passes the app's rules (letters and digits, 20 chars). */
function password() {
  return `Qa${crypto.randomBytes(12).toString("base64url").replace(/[^A-Za-z0-9]/g, "x")}9`;
}

/**
 * Create or refresh one account and its profile documents.
 * @param {object} a The account spec.
 * @return {Promise<object>} Its credentials.
 */
async function upsert(a) {
  const email = emailOf(a.uid);
  const pass = password();
  const props = {email, password: pass, emailVerified: true, displayName: `${a.firstName} ${a.lastName}`};
  try {
    await admin.auth().updateUser(a.uid, props);
  } catch (err) {
    if (err.code !== "auth/user-not-found") throw err;
    await admin.auth().createUser({uid: a.uid, ...props});
  }
  await admin.auth().setCustomUserClaims(a.uid, a.admin ? {admin: true} : null);

  const base = {userId: a.uid, createdAt: now(), updatedAt: now()};
  const batch = db.batch();
  // The same documents real sign-up creates (createUserProfileDocs), marked as QA.
  batch.set(db.collection("users").doc(a.uid), {
    userId: a.uid, firstName: a.firstName, lastName: a.lastName, email, role: a.role,
    phoneNumber: null, emailVerified: true, phoneVerified: false, verified: !!(a.seller || a.expert),
    kycStatus: a.seller || a.expert ? "approved" : null,
    businessName: a.seller ? "QA Test Store" : null,
    location: null, locationEnabled: false, notificationsEnabled: false,
    isActive: true, profileComplete: true, qaTestAccount: true, createdAt: now(), updatedAt: now(),
  }, {merge: true});
  batch.set(db.collection("services").doc(a.uid), {...base, verified: false, verifying: false, verifiedServices: []}, {merge: true});
  batch.set(db.collection("field-experts").doc(a.uid), a.expert ? {
    ...base, userName: "QA Expert", verified: true, verifiedAt: now(), offersConsultation: true, isAvailableForConsultations: true,
    expertise: [EXPERT_FIELD], bio: "QA test expert. Not a real person.", rating: 0, totalReviews: 0, courses: [],
  } : {...base, expertise: [], rating: 0, totalReviews: 0, verified: false, courses: []}, {merge: true});
  batch.set(db.collection("events").doc(a.uid), {...base, events: []}, {merge: true});
  batch.set(db.collection("bookings").doc(a.uid), {...base, bookings: [], totalBookings: 0}, {merge: true});
  if (a.promoter) {
    batch.set(db.collection("promoters").doc(a.uid), {
      uid: a.uid, displayName: "QA Promoter", email, handle: "QAPROMO", status: "active", payout: null,
      stats: {clicks: 0, orders: 0, deliveredOrders: 0, earned: 0, pending: 0}, qaTestAccount: true, createdAt: now(), updatedAt: now(),
    }, {merge: true});
    batch.set(db.collection("promoter_handles").doc("QAPROMO"), {uid: a.uid}, {merge: true});
  }
  if (a.admin) batch.set(db.collection("admins").doc(a.uid), {email, grantedBy: "qa-accounts.cjs", qaTestAccount: true}, {merge: true});
  await batch.commit();
  return {uid: a.uid, email, password: pass, role: a.role, seller: !!a.seller, expert: !!a.expert, promoter: !!a.promoter, admin: !!a.admin};
}

// Where QA data can end up: [collection, field holding a uid]. Doc ids equal to the uid are
// covered separately. Ledger journals are history and stay; their QA accounts are listed.
const OWNED = [
  ["orders", "userId"], ["orders", "providerId"], ["product_orders", "buyerId"], ["product_orders", "providerId"],
  ["payments", "userId"], ["consultationRequests", "userId"], ["serviceRequests", "userId"], ["withdrawals", "userId"],
  ["courseEnrollments", "userId"], ["eventOrders", "userId"], ["eventTickets", "userId"], ["products", "providerId"],
  ["courses", "providerId"], ["promo_campaigns", "providerId"], ["promo_attributions", "promoterId"], ["promo_invites", "promoterId"],
  ["certificates", "userId"], ["reviews", "userId"], ["product_reviews", "buyerId"], ["conversations", "userId"], ["conversations", "expertId"],
  ["earning_holds", "providerId"], ["consultationSessions", "userId"], ["orderSecrets", "userId"],
];
const BY_ID = ["users", "services", "field-experts", "events", "bookings", "wallets", "promoters", "publicProfiles", "admins", "emailSignupCodes"];

/**
 * Delete (or count) everything belonging to the QA accounts.
 * @param {boolean} really Delete when true; otherwise only report.
 */
async function cleanup(really) {
  const uids = ACCOUNTS.map((a) => a.uid);
  const refs = new Map();
  for (const [coll, field] of OWNED) {
    for (const uid of uids) {
      const snap = await db.collection(coll).where(field, "==", uid).get();
      snap.forEach((d) => refs.set(d.ref.path, d.ref));
    }
  }
  for (const coll of BY_ID) for (const uid of uids) refs.set(`${coll}/${uid}`, db.collection(coll).doc(uid));
  refs.set("promoter_handles/QAPROMO", db.doc("promoter_handles/QAPROMO"));
  const byColl = {};
  for (const p of refs.keys()) byColl[p.split("/")[0]] = (byColl[p.split("/")[0]] || 0) + 1;
  console.log(really ? "Deleting:" : "Would delete (dry run, add --yes to delete):");
  for (const [c, n] of Object.entries(byColl).sort()) console.log(`  ${String(n).padStart(4)} ${c}`);
  console.log(`  + ${uids.length} sign-in accounts, and the notifications/transactions under each user`);
  if (!really) return;
  for (const ref of refs.values()) await db.recursiveDelete(ref);
  for (const uid of uids) await admin.auth().deleteUser(uid).catch((e) => e.code === "auth/user-not-found" || console.warn(uid, e.message));
  if (fs.existsSync(CREDENTIALS)) fs.unlinkSync(CREDENTIALS);
  console.log("Done. Ledger history for these accounts remains (journals are append-only); run the daily reconciliation to confirm the books still balance.");
}

(async () => {
  const cmd = process.argv[2];
  const project = admin.app().options.projectId || "(key file project)";
  console.log(`Project: ${project}`);
  if (cmd === "create") {
    const creds = [];
    for (const a of ACCOUNTS) {
      creds.push(await upsert(a));
      console.log(`  ready: ${a.uid} (${emailOf(a.uid)})`);
    }
    fs.mkdirSync(path.dirname(CREDENTIALS), {recursive: true});
    fs.writeFileSync(CREDENTIALS, JSON.stringify({project, createdAt: new Date().toISOString(), accounts: creds}, null, 2));
    console.log(`Credentials saved to ${path.relative(process.cwd(), CREDENTIALS)} (git-ignored).`);
  } else if (cmd === "list") {
    for (const a of ACCOUNTS) {
      const u = await admin.auth().getUser(a.uid).catch(() => null);
      console.log(`  ${a.uid.padEnd(14)} ${u ? "exists" : "missing"}${u?.customClaims?.admin ? " (admin)" : ""}`);
    }
  } else if (cmd === "cleanup") {
    await cleanup(process.argv.includes("--yes"));
  } else {
    console.error("Usage: node functions/scripts/qa-accounts.cjs create|list|cleanup [--yes] [--project id]");
    process.exit(1);
  }
  process.exit(0);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
