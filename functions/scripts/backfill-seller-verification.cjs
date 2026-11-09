// One-off: set every product's providerVerified from its seller's real status
// (users/{uid}.verified, which only an admin sets). Until this change the
// provider app saved providerVerified: true on every listing.
// syncSellerVerification keeps them in step afterwards.
//
// Dry run by default; nothing is written until you pass --apply.
//
//   cd functions
//   node scripts/backfill-seller-verification.cjs
//   node scripts/backfill-seller-verification.cjs --apply
const admin = require("firebase-admin");

const apply = process.argv.includes("--apply");

if (process.env.FIRESTORE_EMULATOR_HOST) {
  admin.initializeApp({projectId: process.env.GCLOUD_PROJECT || "demo-easybuka"});
} else {
  admin.initializeApp({credential: admin.credential.cert(require("../secrete_key.json"))});
}
const db = admin.firestore();

async function main() {
  const products = (await db.collection("products").get()).docs;
  const verifiedBySeller = new Map();
  const changes = [];
  for (const p of products) {
    const uid = p.get("providerId");
    if (!verifiedBySeller.has(uid)) {
      const user = uid ? await db.collection("users").doc(uid).get() : null;
      verifiedBySeller.set(uid, user?.get("verified") === true);
    }
    const verified = verifiedBySeller.get(uid);
    if (p.get("providerVerified") !== verified) changes.push({ref: p.ref, title: p.get("title"), uid, verified});
  }

  for (const c of changes) console.log(`${c.ref.path}  "${c.title}"  seller ${c.uid}  providerVerified -> ${c.verified}`);
  console.log(`\n${changes.length} of ${products.length} products to change`);
  if (!apply) {
    console.log("Dry run: nothing written. Re-run with --apply.");
    return;
  }
  for (let i = 0; i < changes.length; i += 400) {
    const batch = db.batch();
    changes.slice(i, i + 400).forEach((c) => batch.update(c.ref, {providerVerified: c.verified}));
    await batch.commit();
  }
  console.log(`Updated ${changes.length} products.`);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
