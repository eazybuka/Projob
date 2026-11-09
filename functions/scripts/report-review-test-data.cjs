// READ-ONLY report for the 26 Oct portal review cleanup
// (docs/bug-reports/2026-10-26-user-portal-review.md, items B3, C1-C5, B4, B9).
// Lists every record the cleanup might touch so the exact ids can be chosen
// before anything is changed. It never writes to Firestore.
//
//   cd functions
//   node scripts/report-review-test-data.cjs                    # prints, saves review-cleanup-report.json
//   node scripts/report-review-test-data.cjs --out <file.json>
//
// The JSON file holds user names and review text: keep it local, don't commit it.
const fs = require("fs");
const admin = require("firebase-admin");

const outIdx = process.argv.indexOf("--out");
const outFile = outIdx > -1 ? process.argv[outIdx + 1] : "review-cleanup-report.json";

if (process.env.FIRESTORE_EMULATOR_HOST) {
  admin.initializeApp({projectId: process.env.GCLOUD_PROJECT || "demo-easybuka"});
} else {
  admin.initializeApp({credential: admin.credential.cert(require("../secrete_key.json"))});
}
const db = admin.firestore();

const SEEDED_PRODUCT_IDS = new Set([
  "prod_bosch_cordless_drill", "prod_fluke_multimeter_115", "prod_mastercraft_pipe_wrench_set",
  "prod_ceramic_hair_steamer", "prod_karcher_pressure_washer", "prod_commercial_blender_3200w",
]);
const TYPOS = /loong|\bdying\b|swrvice|sevice/i;

const iso = (v) => (v && typeof v.toDate === "function" ? v.toDate().toISOString() : v || null);
const short = (s, n = 80) => (typeof s === "string" && s.length > n ? `${s.slice(0, n)}…` : s || "");
const all = async (name) => (await db.collection(name).get()).docs;

async function main() {
  const report = {};

  const catalog = await all("services-catalog");
  const catalogName = Object.fromEntries(catalog.map((d) => [d.id, d.data().serviceName]));
  report.servicesCatalog = catalog.map((d) => {
    const x = d.data();
    const subNames = (x.subcategories || []).flatMap((c) => [c.name, ...(c.subServices || []).map((s) => s.name)]);
    const text = [x.serviceName, x.description, ...subNames].join(" | ");
    return {
      id: d.id, serviceName: x.serviceName, category: x.category || null,
      rating: x.rating ?? null, serviceRatingSum: x.serviceRatingSum ?? null, serviceRatingCount: x.serviceRatingCount ?? null,
      typo: TYPOS.test(text) ? short(text, 200) : null,
    };
  });

  report.reviews = (await all("reviews")).map((d) => {
    const x = d.data();
    return {
      id: d.id, service: catalogName[x.serviceId] || x.serviceId, providerId: x.providerId, userId: x.userId,
      userName: x.userName, serviceRating: x.serviceRating, providerRating: x.providerRating,
      comment: short(x.comment), createdAt: iso(x.createdAt),
    };
  });

  report.consultationReviews = (await all("consultationReviews")).map((d) => {
    const x = d.data();
    return {
      id: d.id, expertId: x.expertId, expertiseType: x.expertiseType, userName: x.userName,
      rating: x.rating, comment: short(x.comment), createdAt: iso(x.createdAt),
    };
  });

  report.productReviews = (await all("product_reviews")).map((d) => {
    const x = d.data();
    return {
      id: d.id, productId: x.productId, userName: x.userName, rating: x.rating,
      comment: short(x.comment || x.review), createdAt: iso(x.createdAt),
    };
  });

  report.products = (await all("products")).map((d) => {
    const x = d.data();
    const flags = [];
    if (SEEDED_PRODUCT_IDS.has(d.id)) flags.push("seeded-demo");
    if (/projob/i.test(x.providerName || "")) flags.push("projob-name");
    if (!x.providerProfileImage) flags.push("no-seller-avatar");
    if (TYPOS.test(`${x.title} ${x.description}`)) flags.push("typo");
    return {
      id: d.id, title: x.title, brand: x.brand, status: x.status, providerId: x.providerId,
      providerName: x.providerName, rating: x.rating ?? null, reviewCount: x.reviewCount ?? null,
      thumbnailUrl: short(x.thumbnailUrl, 120), images: (x.images || []).map((u) => short(u, 120)), flags,
    };
  });

  const now = Date.now();
  report.events = (await all("events")).map((d) => {
    const x = d.data();
    const start = Date.parse(x.startDateTime || "");
    const end = Date.parse(x.endDateTime || "");
    const flags = [];
    if (!String(x.title || x.eventName || "").trim()) flags.push("no-title");
    if ((end || start) < now) flags.push("ended");
    if (start && end && end <= start) flags.push("end-not-after-start");
    return {
      id: d.id, title: x.title || x.eventName || null, status: x.status, providerId: x.providerId,
      startDateTime: x.startDateTime || null, endDateTime: x.endDateTime || null,
      ticketsSold: x.totalTicketsSold ?? x.ticketSoldCount ?? 0, flags,
    };
  });

  report.courses = (await all("courses")).map((d) => {
    const x = d.data();
    const flags = [];
    if (!x.thumbnailUrl) flags.push("no-thumbnail");
    if (TYPOS.test(`${x.title} ${x.description}`)) flags.push("typo");
    return {id: d.id, title: x.title, status: x.status, thumbnailUrl: short(x.thumbnailUrl, 160), flags};
  });

  // Seller names carried on products come from the seller's profile.
  const sellerIds = [...new Set(report.products.map((p) => p.providerId).filter(Boolean))];
  report.sellers = [];
  for (const uid of sellerIds) {
    const x = (await db.collection("users").doc(uid).get()).data() || {};
    report.sellers.push({
      id: uid, businessName: x.businessName || null, fullName: x.fullName || x.name || null,
      hasProfileImage: !!(x.profileImage || x.photoURL),
    });
  }

  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

  const count = (rows, flag) => rows.filter((r) => r.flags.includes(flag)).length;
  console.log(`Saved ${outFile}`);
  console.log(`services-catalog: ${report.servicesCatalog.length} (${report.servicesCatalog.filter((s) => s.typo).length} with typos)`);
  console.log(`reviews: ${report.reviews.length}, consultationReviews: ${report.consultationReviews.length}, product_reviews: ${report.productReviews.length}`);
  console.log(`products: ${report.products.length} (seeded ${count(report.products, "seeded-demo")}, projob-name ${count(report.products, "projob-name")})`);
  console.log(`events: ${report.events.length} (no-title ${count(report.events, "no-title")}, ended ${count(report.events, "ended")})`);
  console.log(`courses: ${report.courses.length}, sellers: ${report.sellers.length}`);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
