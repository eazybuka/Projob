/**
 * READ-ONLY wallet audit (Phase 0 of the payments revamp).
 *
 * Until the Phase 0 rules deploy, any signed-in user could write any wallet
 * from the browser. This compares every wallet's stored balance with the
 * balance its own transaction history explains, and lists the wallets that
 * don't add up so a human can review them. It never writes anything.
 *
 * Usage (from functions/):  node audit-wallet-balances.cjs [toleranceNaira]
 * Needs ./secrete_key.json (same as seed-marketplace.cjs).
 */
const admin = require("firebase-admin");

const serviceAccount = require("./secrete_key.json");

if (!admin.apps.length) {
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
    });
}

const db = admin.firestore();
const tolerance = Number(process.argv[2]) || 1;

// Transaction types written by Cloud Functions that add to a balance when
// the record has neither `direction` nor balanceBefore/balanceAfter.
const CREDIT_TYPES = new Set([
    "top_up", "service_payout", "course_payout", "marketplace_payout", "credit",
    "provider_lateness_refund", "service_refund", "consultation_refund",
    "dispute_refund", "marketplace_refund", "order_refund",
]);

/**
 * Signed effect of one transaction on the spendable balance, in naira.
 * Withdrawals reduce the balance when requested (pending) and give it back
 * only if rejected (status cancelled), mirroring requestWithdrawal/rejectWithdrawal.
 */
function effectOf(tx) {
    const amount = Number(tx.amount) || 0;
    if (tx.type === "withdrawal") return tx.status === "cancelled" ? 0 : -amount;
    if (tx.status && !["completed", "success"].includes(tx.status)) return 0;
    if (tx.direction === "credit") return amount;
    if (tx.direction === "debit") return -amount;
    if (typeof tx.balanceBefore === "number" && typeof tx.balanceAfter === "number") {
        return tx.balanceAfter - tx.balanceBefore;
    }
    if (tx.type === "debit") return -amount;
    return CREDIT_TYPES.has(tx.type) ? amount : -amount;
}

async function audit() {
    console.log("🔎 Auditing wallet balances (read-only)...\n");

    // Legacy client-side marketplace code wrote to a top-level collection.
    const legacyByUser = new Map();
    const legacySnap = await db.collection("walletTransactions").get();
    legacySnap.forEach((d) => {
        const tx = d.data();
        if (!tx.userId) return;
        const sign = tx.type === "debit" ? -1 : 1;
        legacyByUser.set(tx.userId, (legacyByUser.get(tx.userId) || 0) + sign * (Number(tx.amount) || 0));
    });

    const wallets = await db.collection("wallets").get();
    const findings = [];

    for (const w of wallets.docs) {
        const data = w.data();
        const stored = Number(data.balance) || 0;
        const txSnap = await w.ref.collection("transactions").get();
        let explained = 0;
        txSnap.forEach((t) => {
            explained += effectOf(t.data());
        });
        const legacy = legacyByUser.get(w.id) || 0;
        const diff = stored - (explained + legacy);
        if (Math.abs(diff) > tolerance || stored < 0) {
            findings.push({
                walletId: w.id,
                stored,
                explainedBySubcollection: explained,
                legacyTopLevel: legacy,
                unexplained: diff,
                txCount: txSnap.size,
                updatedAt: data.updatedAt?.toDate?.().toISOString() || "",
            });
        }
    }

    findings.sort((a, b) => Math.abs(b.unexplained) - Math.abs(a.unexplained));
    console.log(`Wallets checked: ${wallets.size}`);
    console.log(`Wallets that don't add up (> ₦${tolerance}): ${findings.length}\n`);
    if (findings.length) console.table(findings);
    console.log("\nA positive 'unexplained' amount is money in a wallet that no transaction accounts for:");
    console.log("review those first, and freeze withdrawals for them until explained.");
}

audit().then(() => process.exit(0)).catch((err) => {
    console.error("❌ Audit failed:", err);
    process.exit(1);
});
