// Read-only audit (PR-18): does the admin Commission report agree with the ledger?
//
// The report adds up promo_attributions by status: pending (paid, waiting for delivery) → held
// (48-hour hold) → paid (in the promoter's wallet), or reversed (refunded). For each promoter this
// checks:
//   - held attributions add up to the promoter's ledger hold  (promoter:<uid>:pending)
//   - every held/paid attribution names its ledger journals, and they exist
//   - every paid attribution's release journal credited the promoter's wallet with its commission
// Writes nothing. Exit code 1 if anything differs.
//
//   cd functions && npm run build && node scripts/audit-promoter-commissions.cjs [--project id]
const path = require("path");
const fs = require("fs");
const admin = require("firebase-admin");

const args = process.argv.slice(2);
const pi = args.indexOf("--project");
const project = pi >= 0 ? args.splice(pi, 2)[1] : JSON.parse(fs.readFileSync(path.join(__dirname, "../../.firebaserc"), "utf8")).projects.default;
process.env.GOOGLE_CLOUD_QUOTA_PROJECT = process.env.GOOGLE_CLOUD_QUOTA_PROJECT || project;
admin.initializeApp({projectId: project});
const db = admin.firestore();
const ledger = require("../lib/payments/ledger/index.js");
const naira = (kobo) => `₦${(kobo / 100).toLocaleString("en-NG")}`;

(async () => {
  console.log(`Project: ${project} (read-only)`);
  const attributions = (await db.collection("promo_attributions").get()).docs.map((d) => ({id: d.id, ...d.data()}));
  const byPromoter = new Map();
  for (const a of attributions) {
    if (!a.promoterId) continue;
    if (!byPromoter.has(a.promoterId)) byPromoter.set(a.promoterId, []);
    byPromoter.get(a.promoterId).push(a);
  }
  const problems = [];
  const totals = {pending: 0, held: 0, paid: 0, reversed: 0};
  for (const [uid, rows] of byPromoter) {
    let heldKobo = 0;
    for (const a of rows) {
      const kobo = Math.round((Number(a.commissionAmount) || 0) * 100);
      if (a.status in totals) totals[a.status] += kobo;
      if (a.status === "held") heldKobo += kobo;
      if (a.status !== "held" && a.status !== "paid") continue;
      const journalIds = Array.isArray(a.journalIds) ? a.journalIds : [];
      if (!journalIds.length) {
        problems.push(`${a.id} (${a.status}, ${naira(kobo)}): names no ledger journal`);
        continue;
      }
      for (const j of journalIds) {
        if (!(await db.collection(ledger.LEDGER_COLLECTIONS.journals).doc(j).get()).exists) problems.push(`${a.id}: journal ${j} doesn't exist`);
      }
      if (a.status === "paid") {
        const wallet = ledger.userWalletAccount(uid);
        let credited = 0;
        for (const j of journalIds) {
          const entries = await db.collection(ledger.LEDGER_COLLECTIONS.entries).where("journalId", "==", j).get();
          for (const e of entries.docs) {
            const x = e.data();
            if (x.accountId === wallet && x.direction === "credit") credited += Number(x.amountKobo) || 0;
          }
        }
        if (credited !== kobo) problems.push(`${a.id} (paid ${naira(kobo)}): the promoter's wallet was credited ${naira(credited)}`);
      }
    }
    const ledgerHeld = await ledger.getAccountBalanceKobo(db, ledger.promoterPendingAccount(uid));
    if (ledgerHeld !== heldKobo) problems.push(`promoter ${uid}: report shows ${naira(heldKobo)} held, ledger hold ${naira(ledgerHeld)}`);
  }
  console.log(`Promoters: ${byPromoter.size}, attributions: ${attributions.length}`);
  console.log(`Report totals: pending ${naira(totals.pending)}, held ${naira(totals.held)}, paid ${naira(totals.paid)}, reversed ${naira(totals.reversed)}`);
  if (problems.length) {
    console.log(`\n${problems.length} difference(s):`);
    for (const p of problems) console.log(`  ${p}`);
    process.exit(1);
  }
  console.log("\nThe commission report agrees with the ledger.");
  process.exit(0);
})().catch((err) => {
  console.error(err.message || err);
  process.exit(2);
});
