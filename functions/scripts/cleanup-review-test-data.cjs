// Removes the test data found in the 26 Oct portal review
// (docs/bug-reports/2026-10-26-user-portal-review.md: B3, B4, B9, C1-C5).
// Ids come from scripts/report-review-test-data.cjs, run on 9 Nov 2026.
//
// Dry run by default: prints every planned change and what still points at it.
// --apply first saves every document it will touch to
// review-cleanup-backup-<timestamp>.json, then writes.
//
//   cd functions
//   node scripts/cleanup-review-test-data.cjs            # dry run
//   node scripts/cleanup-review-test-data.cjs --apply
const fs = require("fs");
const admin = require("firebase-admin");

const apply = process.argv.includes("--apply");

if (process.env.FIRESTORE_EMULATOR_HOST) {
  admin.initializeApp({projectId: process.env.GCLOUD_PROJECT || "demo-easybuka"});
} else {
  admin.initializeApp({credential: admin.credential.cert(require("../secrete_key.json"))});
}
const db = admin.firestore();
const del = admin.firestore.FieldValue.delete();

// Seeded demo listings (seed-marketplace.cjs) and the Comb with another product's photos.
const PRODUCT_IDS = [
  "prod_bosch_cordless_drill", "prod_fluke_multimeter_115", "prod_mastercraft_pipe_wrench_set",
  "prod_ceramic_hair_steamer", "prod_karcher_pressure_washer", "prod_commercial_blender_3200w",
  "dVVXPRBut5eEjWcSk7w3", // Comb
];
const KEPT_PRODUCT_WITH_TEST_REVIEWS = "oQJiwwfo1Hl62tl5cNzH"; // Shampoo
const HAIRSTYLE_CATALOG_ID = "7inDo5RbNFjQoDtgDqiy";
// Untitled, zero-length September event that sold 3 tickets: cancel, don't delete.
const CANCEL_EVENT_ID = "NEzjlk4uzAEcXX7Sn39R";
const DYEING_COURSE_IDS = ["course_1789743482881_0l48fld", "course_1789748310421_jd43l5y"];

const ops = []; // {ref, kind: "delete" | "update", data?, why}
const plan = (ref, kind, why, data) => ops.push({ref, kind, why, data});
const exists = async (ref) => (await ref.get()).exists;

async function build() {
  // ---- products and everything pointing at them
  for (const id of PRODUCT_IDS) {
    const ref = db.collection("products").doc(id);
    if (await exists(ref)) plan(ref, "delete", "test product");
  }
  const productSet = new Set(PRODUCT_IDS);
  for (const d of (await db.collection("product_reviews").get()).docs) {
    const pid = d.data().productId;
    if (productSet.has(pid) || pid === KEPT_PRODUCT_WITH_TEST_REVIEWS) plan(d.ref, "delete", `test product review (${pid})`);
  }
  plan(db.collection("products").doc(KEPT_PRODUCT_WITH_TEST_REVIEWS), "update", "reset rating after removing its test review",
    {rating: 0, reviewCount: 0});
  for (const d of (await db.collection("cart").get()).docs) {
    if (productSet.has(d.data().productId)) plan(d.ref, "delete", `cart item for deleted product ${d.data().productId}`);
  }
  for (const d of (await db.collection("user_wishlists").get()).docs) {
    const items = d.data().items || [];
    const kept = items.filter((it) => !productSet.has(it.productId || it.id));
    if (kept.length !== items.length) plan(d.ref, "update", `drop ${items.length - kept.length} deleted product(s) from wishlist`, {items: kept});
  }

  // ---- service + consultation reviews, the order stamps, and the running totals
  const providerIds = new Set();
  for (const d of (await db.collection("reviews").get()).docs) {
    plan(d.ref, "delete", `test service review: "${d.data().comment || ""}"`);
    providerIds.add(d.data().providerId);
    const order = db.collection("orders").doc(d.id);
    if (await exists(order)) plan(order, "update", "clear review stamp", {rating: del, serviceRating: del, review: del, ratedAt: del});
  }
  const expertIds = new Set();
  for (const d of (await db.collection("consultationReviews").get()).docs) {
    plan(d.ref, "delete", `test consultation review: "${d.data().comment || ""}"`);
    expertIds.add(d.data().expertId);
    const order = db.collection("orders").doc(d.id);
    if (await exists(order)) plan(order, "update", "clear review stamp", {rating: del, review: del, ratedAt: del});
  }
  plan(db.collection("services-catalog").doc(HAIRSTYLE_CATALOG_ID), "update", "reset service rating totals",
    {serviceRatingSum: del, serviceRatingCount: del, rating: del});
  for (const uid of providerIds) {
    const ref = db.collection("users").doc(uid);
    if (uid && await exists(ref)) plan(ref, "update", "reset provider rating totals", {ratingSum: del, ratingCount: del, rating: del});
  }
  for (const uid of expertIds) {
    const ref = db.collection("field-experts").doc(uid);
    if (uid && await exists(ref)) plan(ref, "update", "reset expert rating totals", {ratingSum: del, ratingCount: del, rating: del});
  }

  // ---- catalog typo: "Loong weaves"
  const hair = (await db.collection("services-catalog").doc(HAIRSTYLE_CATALOG_ID).get()).data() || {};
  const fix = (s) => (typeof s === "string" ? s.replace(/\bLoong\b/g, "Long").replace(/\bloong\b/g, "long") : s);
  const subcategories = (hair.subcategories || []).map((c) => ({
    ...c, name: fix(c.name), description: fix(c.description),
    subServices: (c.subServices || []).map((s) => ({...s, name: fix(s.name), description: fix(s.description)})),
  }));
  if (JSON.stringify(subcategories) !== JSON.stringify(hair.subcategories || [])) {
    plan(db.collection("services-catalog").doc(HAIRSTYLE_CATALOG_ID), "update", "fix \"Loong\" -> \"Long\"", {subcategories});
  }

  // ---- events
  for (const d of (await db.collection("events").get()).docs) {
    const x = d.data();
    const titled = String(x.title || x.eventName || "").trim();
    if (!titled && !x.status && !x.startDateTime) plan(d.ref, "delete", "empty untitled event doc");
  }
  const tickets = await db.collection("eventTickets").where("eventId", "==", CANCEL_EVENT_ID).get();
  plan(db.collection("events").doc(CANCEL_EVENT_ID), "update",
    `hide untitled zero-length event (keeps its ${tickets.size} ticket(s) readable)`,
    {status: "cancelled", cancellationReason: "Test event removed during data cleanup"});

  // ---- courses: "dying" -> "Dyeing", and drop thumbnails that are web pages, not images
  for (const id of DYEING_COURSE_IDS) {
    const ref = db.collection("courses").doc(id);
    if (!(await exists(ref))) continue;
    const enrolled = (await db.collection("courseEnrollments").where("courseId", "==", id).get()).size;
    plan(ref, "update", `title + broken thumbnail (${enrolled} enrolment(s))`, {title: "Dyeing", thumbnailUrl: del});
  }
}

const show = (v) => JSON.stringify(v, (_k, val) => (val === del ? "<delete field>" : val)).slice(0, 160);

async function main() {
  await build();
  for (const op of ops) {
    console.log(`${op.kind.padEnd(6)} ${op.ref.path}  ${op.why}${op.data ? `  ${show(op.data)}` : ""}`);
  }
  const deletes = ops.filter((o) => o.kind === "delete").length;
  console.log(`\n${ops.length} changes (${deletes} deletes, ${ops.length - deletes} updates)`);
  if (!apply) {
    console.log("Dry run: nothing written. Re-run with --apply.");
    return;
  }

  const backup = {};
  for (const op of ops) {
    const snap = await op.ref.get();
    backup[op.ref.path] = snap.exists ? snap.data() : null;
  }
  const backupFile = `review-cleanup-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2));
  console.log(`Backed up ${Object.keys(backup).length} documents to ${backupFile}`);

  // Batches cap at 500 writes; several updates to one doc are merged first.
  const merged = new Map();
  for (const op of ops) {
    const prev = merged.get(op.ref.path);
    if (op.kind === "delete") merged.set(op.ref.path, {ref: op.ref, kind: "delete"});
    else if (!prev) merged.set(op.ref.path, {ref: op.ref, kind: "update", data: {...op.data}});
    else if (prev.kind === "update") Object.assign(prev.data, op.data);
  }
  const writes = [...merged.values()];
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const w of writes.slice(i, i + 400)) {
      if (w.kind === "delete") batch.delete(w.ref);
      else batch.update(w.ref, w.data);
    }
    await batch.commit();
  }
  console.log(`Applied ${writes.length} document writes.`);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
