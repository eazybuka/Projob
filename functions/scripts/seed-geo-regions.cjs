// Seed marketplace shipping reference data (spec 0008): Nigeria's states with
// their main cities (geo_regions), the six geopolitical zones
// (shipping_zones) and the platform shipping limits
// (platform_settings/marketplace). Admins edit these afterwards, so existing
// documents are left alone unless --force is passed.
//
//   cd functions
//   node scripts/seed-geo-regions.cjs            # production (secrete_key.json)
//   node scripts/seed-geo-regions.cjs --force    # overwrite admin edits
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-x node scripts/seed-geo-regions.cjs
const admin = require("firebase-admin");
const data = require("./data/ng-states.json");

const force = process.argv.includes("--force");

if (process.env.FIRESTORE_EMULATOR_HOST) {
  admin.initializeApp({projectId: process.env.GCLOUD_PROJECT || "demo-easybuka"});
} else {
  admin.initializeApp({credential: admin.credential.cert(require("../secrete_key.json"))});
}
const db = admin.firestore();

const slug = (name) => name.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/**
 * Write a document unless it exists (or --force).
 * @param {FirebaseFirestore.DocumentReference} ref Where.
 * @param {object} doc What.
 * @return {Promise<boolean>} Whether it was written.
 */
async function put(ref, doc) {
  if (!force && (await ref.get()).exists) return false;
  await ref.set({...doc, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
  return true;
}

async function main() {
  let written = 0;
  let skipped = 0;
  const count = (ok) => ok ? written++ : skipped++;

  for (const s of data.states) {
    count(await put(db.collection("geo_regions").doc(s.code), {
      code: s.code,
      name: s.name,
      aliases: s.aliases,
      cities: s.cities.map((name) => ({id: slug(name), name})),
      isActive: true,
    }));
  }
  for (const z of data.zones) {
    count(await put(db.collection("shipping_zones").doc(z.id), {name: z.name, stateCodes: z.stateCodes, isActive: true}));
  }
  count(await put(db.collection("platform_settings").doc("marketplace"), {
    minShippingFee: 0,
    maxShippingFee: 50000,
    legacyFlatFee: 2500,
  }));

  console.log(`✅ Shipping reference data: ${written} written, ${skipped} already there${force ? "" : " (use --force to overwrite)"}`);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error("❌ seed-geo-regions failed:", err);
  process.exit(1);
});
