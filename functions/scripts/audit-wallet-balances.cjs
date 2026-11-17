// Read-only audit (LED-11): does every wallet the apps show match the ledger?
//
// The apps read `wallets/{uid}` (balance, heldEarnings); the ledger is the source of truth. For
// every wallet this compares:
//   balance       vs  user:<uid>:wallet          (spendable)
//   heldEarnings  vs  provider:<uid>:pending + promoter:<uid>:pending  (48-hour holds)
// and checks that each ledger account's stored balance equals the sum of its entries, and that
// the whole ledger balances (debits = credits). Writes nothing.
//
//   cd functions && npm run build && node scripts/audit-wallet-balances.cjs [--project id] [uid ...]
//
// Needs credentials for the project, e.g. `gcloud auth application-default login`.
// Exit code 1 if anything differs.
const path = require("path");
const fs = require("fs");
const admin = require("firebase-admin");

const args = process.argv.slice(2);
const pi = args.indexOf("--project");
const project = pi >= 0 ? args.splice(pi, 2)[1] : JSON.parse(fs.readFileSync(path.join(__dirname, "../../.firebaserc"), "utf8")).projects.default;
const only = args.filter((a) => !a.startsWith("--"));
process.env.GOOGLE_CLOUD_QUOTA_PROJECT = process.env.GOOGLE_CLOUD_QUOTA_PROJECT || project;
admin.initializeApp({projectId: project});
const db = admin.firestore();
// The compiled ledger module (npm run build), so the audit reads balances exactly as the functions do.
const ledger = require("../lib/payments/ledger/index.js");

const naira = (kobo) => (kobo / 100).toLocaleString("en-NG", {minimumFractionDigits: 0, maximumFractionDigits: 2});

(async () => {
  console.log(`Project: ${project} (read-only)`);
  const wallets = only.length ?
    await Promise.all(only.map((uid) => db.collection("wallets").doc(uid).get())) :
    (await db.collection("wallets").get()).docs;
  const problems = [];
  let checked = 0;
  for (const w of wallets) {
    if (!w.exists) continue;
    const uid = w.id;
    const data = w.data();
    let ids;
    try {
      ids = {wallet: ledger.userWalletAccount(uid), provider: ledger.providerPendingAccount(uid), promoter: ledger.promoterPendingAccount(uid)};
    } catch (err) {
      problems.push(`${uid}: not a valid ledger owner id (${err.message})`);
      continue;
    }
    checked++;
    const [walletKobo, providerKobo, promoterKobo] = await Promise.all([
      ledger.getAccountBalanceKobo(db, ids.wallet),
      ledger.getAccountBalanceKobo(db, ids.provider),
      ledger.getAccountBalanceKobo(db, ids.promoter),
    ]);
    const shownKobo = Math.round((Number(data.balance) || 0) * 100);
    if (shownKobo !== walletKobo) problems.push(`${uid}: wallet shows ₦${naira(shownKobo)}, ledger ₦${naira(walletKobo)} (diff ₦${naira(shownKobo - walletKobo)})`);
    const heldShownKobo = Math.round((Number(data.heldEarnings) || 0) * 100);
    const heldLedgerKobo = providerKobo + promoterKobo;
    if (heldShownKobo !== heldLedgerKobo) problems.push(`${uid}: held earnings show ₦${naira(heldShownKobo)}, ledger ₦${naira(heldLedgerKobo)} (diff ₦${naira(heldShownKobo - heldLedgerKobo)})`);
    // The stored balance must equal the entries (nothing wrote a balance outside postJournal).
    for (const id of Object.values(ids)) {
      const [stored, rebuilt] = await Promise.all([ledger.getAccountBalanceKobo(db, id), ledger.recomputeAccountBalanceKobo(db, id)]);
      if (stored !== rebuilt) problems.push(`${id}: stored ₦${naira(stored)} but entries add up to ₦${naira(rebuilt)}`);
    }
  }
  const trial = await ledger.computeTrialBalance(db);
  console.log(`Wallets checked: ${checked}`);
  console.log(`Trial balance: ${JSON.stringify(trial)}`);
  const tb = trial && (trial.balanced ?? (trial.debitsKobo === trial.creditsKobo));
  if (tb === false) problems.push("the ledger doesn't balance (debits ≠ credits)");
  if (problems.length) {
    console.log(`\n${problems.length} difference(s):`);
    for (const p of problems) console.log(`  ${p}`);
    process.exit(1);
  }
  console.log("\nEvery wallet matches the ledger, and the ledger balances.");
  process.exit(0);
})().catch((err) => {
  console.error(err.message || err);
  process.exit(2);
});
