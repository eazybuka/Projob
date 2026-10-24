// Checkout used to honour three built-in promo codes when no coupon document
// existed. placeProductOrder now only accepts admin-managed coupons
// (marketplace_coupons), so this creates documents for those codes, with the
// same terms, wherever none exist yet. Admins can then edit or switch them off
// in Marketplace > Coupons. Codes that already have a document are left alone.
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

const LEGACY = [
  {code: "WELCOME10", title: "10% Welcome Promo", discountType: "percentage", discountValue: 10, minOrderAmount: 3000},
  {code: "SAVE1000", title: "₦1,000 Special Deal", discountType: "fixed", discountValue: 1000, minOrderAmount: 10000},
  {code: "EAZYBUKA5", title: "5% Trade Discount", discountType: "percentage", discountValue: 5, minOrderAmount: 2000},
];

async function main() {
  console.log(apply ? "APPLIED" : "DRY RUN (nothing written; pass --apply to write)");
  for (const c of LEGACY) {
    const existing = await db.collection("marketplace_coupons").where("code", "==", c.code).limit(1).get();
    if (!existing.empty) {
      console.log(`  - ${c.code}: already has a document (${existing.docs[0].id}), left alone`);
      continue;
    }
    console.log(`  - ${c.code}: ${apply ? "created" : "would create"} (${c.title}, min order ₦${c.minOrderAmount.toLocaleString("en-NG")})`);
    if (!apply) continue;
    await db.collection("marketplace_coupons").doc(c.code.toLowerCase()).set({
      ...c,
      maxDiscountAmount: 0,
      validUntil: null,
      isActive: true,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }
}

main().then(() => process.exit(0)).catch((err) => {
  console.error("❌ migrate-legacy-coupons failed:", err);
  process.exit(1);
});
