// Spec 0008 §6, step 2–3: give every seller who has products but no delivery
// price list a "Default" one, so checkout prices them by route from now on
// without anyone's prices changing: one "Rest of Nigeria" row at the fee they
// charge today (max of the flat fee and their highest product fee, which is
// exactly what placeProductOrder charged them). Then tell them to review it.
//
// Dry run by default; nothing is written until you pass --apply.
//
//   cd functions
//   node scripts/migrate-shipping-profiles.cjs              # report only
//   node scripts/migrate-shipping-profiles.cjs --apply      # write profiles + notify
//   node scripts/migrate-shipping-profiles.cjs --apply --no-notify
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-x node scripts/migrate-shipping-profiles.cjs --apply
//
// Safe to re-run: sellers who already have any price list are skipped, and the
// profile id is fixed ({uid}_default). Profiles only use the fields
// firestore.rules allows, so providers can edit them afterwards.
const admin = require("firebase-admin");

const apply = process.argv.includes("--apply");
const notify = !process.argv.includes("--no-notify");

if (process.env.FIRESTORE_EMULATOR_HOST) {
  admin.initializeApp({projectId: process.env.GCLOUD_PROJECT || "demo-easybuka"});
} else {
  admin.initializeApp({credential: admin.credential.cert(require("../secrete_key.json"))});
}
const db = admin.firestore();

const DEFAULTS = {minShippingFee: 0, maxShippingFee: 50000, legacyFlatFee: 2500};

// Same matching as resolveDestination in src/payments/shipping.ts.
const normalise = (s) => String(s || "").toLowerCase().replace(/\bstate\b/g, "").replace(/[^a-z0-9]/g, "");

/**
 * @param {object[]} regions geo_regions documents.
 * @param {string} text A state as typed somewhere.
 * @return {object|undefined} The matching state.
 */
function matchRegion(regions, text) {
  const name = normalise(text);
  if (!name) return undefined;
  return regions.find((r) => [r.code, r.name, ...(r.aliases || [])].some((n) => normalise(n) === name));
}

/**
 * @param {object|undefined} region A state.
 * @param {string} text A city as typed somewhere.
 * @return {string|null} The listed city id, if any.
 */
function matchCityId(region, text) {
  const name = normalise(text);
  if (!region || !name) return null;
  return (region.cities || []).find((c) => normalise(c.name) === name)?.id || null;
}

async function main() {
  const [settingsSnap, regionsSnap, productsSnap, profilesSnap] = await Promise.all([
    db.collection("platform_settings").doc("marketplace").get(),
    db.collection("geo_regions").get(),
    db.collection("products").get(),
    db.collection("shipping_profiles").get(),
  ]);
  const settings = {...DEFAULTS, ...(settingsSnap.data() || {})};
  const regions = regionsSnap.docs.map((d) => ({code: d.id, ...d.data()}));
  if (regions.length === 0) throw new Error("No geo_regions found. Run scripts/seed-geo-regions.cjs first.");

  const hasProfile = new Set(profilesSnap.docs.map((d) => d.data().providerId));
  const sellers = new Map(); // providerId -> {name, maxFee, productStates: Map<state, count>, products}
  for (const doc of productsSnap.docs) {
    const p = doc.data();
    if (!p.providerId) continue;
    const s = sellers.get(p.providerId) || {name: p.providerName || "", maxFee: 0, productStates: new Map(), products: 0};
    s.products++;
    s.maxFee = Math.max(s.maxFee, Number(p.shipping?.shippingFee) || 0);
    if (p.location?.state) s.productStates.set(p.location.state, (s.productStates.get(p.location.state) || 0) + 1);
    sellers.set(p.providerId, s);
  }

  const report = {created: [], skippedHasProfile: [], skippedNoOrigin: []};
  for (const [providerId, s] of sellers) {
    if (hasProfile.has(providerId)) {
      report.skippedHasProfile.push(`${s.name || providerId}`);
      continue;
    }
    const user = (await db.collection("users").doc(providerId).get()).data() || {};
    // Where they ship from: their profile address, else where most of their products say they are.
    const commonProductState = [...s.productStates.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const region = matchRegion(regions, user.state) || matchRegion(regions, commonProductState);
    if (!region) {
      report.skippedNoOrigin.push(`${s.name || providerId} (${providerId}): profile state "${user.state || ""}", products "${commonProductState || ""}"`);
      continue;
    }
    const fee = Math.min(settings.maxShippingFee, Math.max(settings.legacyFlatFee, s.maxFee));
    const profile = {
      providerId,
      name: "Default",
      isDefault: true,
      origin: {stateCode: region.code, cityId: matchCityId(region, user.city)},
      rates: [{id: "rate_rest_of_country", destination: {type: "rest_of_country"}, fee, etaMinDays: 2, etaMaxDays: 7}],
      pickup: {available: false},
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    report.created.push(`${s.name || providerId}: ships from ${region.name}, ₦${fee.toLocaleString("en-NG")} anywhere in Nigeria (${s.products} products)`);

    if (!apply) continue;
    const ref = db.collection("shipping_profiles").doc(`${providerId}_default`);
    const created = await db.runTransaction(async (t) => {
      if ((await t.get(ref)).exists) return false;
      t.set(ref, profile);
      return true;
    });
    if (created && notify) {
      await db.collection("users").doc(providerId).collection("notifications").add({
        userId: providerId,
        title: "Set your delivery prices by location",
        body: `Buyers now pay delivery based on where they are. We've set your price to ₦${fee.toLocaleString("en-NG")} ` +
          "anywhere in Nigeria (what you charge today). Add cheaper prices for your own state or region in Marketplace → Delivery Prices.",
        category: "system",
        type: "shipping_profile_migrated",
        link: "/marketplace/shipping",
        data: {type: "shipping_profile_migrated"},
        read: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  }

  const list = (title, rows) => {
    console.log(`\n${title} (${rows.length})`);
    rows.forEach((r) => console.log(`  - ${r}`));
  };
  console.log(apply ? "APPLIED" : "DRY RUN (nothing written; pass --apply to write)");
  list(apply ? "Created" : "Would create", report.created);
  list("Skipped, already have a price list", report.skippedHasProfile);
  list("Skipped, couldn't tell where they ship from (they keep the flat fee)", report.skippedNoOrigin);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error("❌ migrate-shipping-profiles failed:", err);
  process.exit(1);
});
