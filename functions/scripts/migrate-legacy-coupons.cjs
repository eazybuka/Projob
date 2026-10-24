// Moves marketplace promo codes into promo_codes/{CODE} (spec 0007), as
// platform codes with the same terms:
//   1. every marketplace_coupons document, and
//   2. the three codes checkout used to honour with no document at all
//      (WELCOME10, SAVE1000, EAZYBUKA5), unless either collection has them.
// Codes that already have a promo_codes document are left alone, and the old
// documents are not deleted: placeProductOrder still falls back to them.
// Admins then edit or switch codes off in Marketplace > Coupons.
//
// Dry run by default; nothing is written until you pass --apply.
//
//   cd functions
//   node scripts/migrate-legacy-coupons.cjs            # report only
//   node scripts/migrate-legacy-coupons.cjs --apply
const admin = require("firebase-admin");

const apply = process.argv.includes("--apply");

if (process.env.FIRESTORE_EMULATOR_HOST) {
  admin.initializeApp({projectId: process.env.GCLOUD_PROJECT || "demo-easybuka"});
} else {
  admin.initializeApp({credential: admin.credential.cert(require("../secrete_key.json"))});
}
const db = admin.firestore();

const BUILT_IN = [
  {code: "WELCOME10", title: "10% Welcome Promo", discountType: "percentage", discountValue: 10, minOrderAmount: 3000},
  {code: "SAVE1000", title: "₦1,000 Special Deal", discountType: "fixed", discountValue: 1000, minOrderAmount: 10000},
  {code: "EAZYBUKA5", title: "5% Trade Discount", discountType: "percentage", discountValue: 5, minOrderAmount: 2000},
];
const CODE_PATTERN = /^[A-Z0-9_-]{3,30}$/;

async function main() {
  console.log(apply ? "APPLIED" : "DRY RUN (nothing written; pass --apply to write)");
  const legacy = await db.collection("marketplace_coupons").get();
  const sources = legacy.docs.map((d) => ({from: `marketplace_coupons/${d.id}`, data: d.data()}));
  for (const c of BUILT_IN) {
    if (!sources.some((s) => String(s.data.code || "").toUpperCase() === c.code)) {
      sources.push({from: "built-in", data: {...c, maxDiscountAmount: 0, validUntil: null, isActive: true}});
    }
  }

  for (const {from, data} of sources) {
    const code = String(data.code || "").trim().toUpperCase();
    if (!CODE_PATTERN.test(code)) {
      console.log(`  - ${from}: code "${data.code}" can't be a promo code ID, skipped (fix it by hand)`);
      continue;
    }
    const ref = db.collection("promo_codes").doc(code);
    if ((await ref.get()).exists) {
      console.log(`  - ${code}: already in promo_codes, left alone`);
      continue;
    }
    console.log(`  - ${code}: ${apply ? "created" : "would create"} from ${from}${data.isActive === false ? " (switched off)" : ""}`);
    if (!apply) continue;
    await ref.set({
      code,
      kind: "platform",
      title: data.title || "",
      discountType: data.discountType,
      discountValue: Number(data.discountValue) || 0,
      minOrderAmount: Number(data.minOrderAmount) || 0,
      maxDiscountAmount: Number(data.maxDiscountAmount) || 0,
      validUntil: data.validUntil || null,
      isActive: data.isActive === true,
      usedCount: 0,
      migratedFrom: from,
      createdAt: data.createdAt || admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }
}

main().then(() => process.exit(0)).catch((err) => {
  console.error("❌ migrate-legacy-coupons failed:", err);
  process.exit(1);
});
