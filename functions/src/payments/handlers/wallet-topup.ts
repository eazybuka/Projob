// Wallet top-up: Paystack charge → customer wallet.
//
// Shadow mode until Phase 3: the ledger wallet is credited here, and the
// legacy `wallets/{uid}.balance` the apps read is credited in the same
// transaction. Other wallet movements (payments, refunds, payouts) still
// touch only the legacy balance until they move onto the ledger in Phase 3,
// and Phase 5 posts opening balances for what predates the ledger.

import {FieldValue} from "firebase-admin/firestore";
import {postJournal, userWalletAccount} from "../ledger/index.js";
import {PaymentFlaggedError, PurposeHandler, chargeLedgerEntries} from "../fulfillment.js";

export interface WalletTopUpHooks {
  /** Called once after the credit commits (e.g. to notify the user). */
  onCredited?: (userId: string, amountNaira: number, newBalanceNaira: number, reference: string) => Promise<void>;
}

/**
 * Build the wallet_topup purpose handler.
 * @param {WalletTopUpHooks} hooks Optional post-commit hooks.
 * @return {PurposeHandler} The handler.
 */
export function makeWalletTopUpHandler(hooks: WalletTopUpHooks = {}): PurposeHandler {
  return async (t, {db, reference, payment, transaction, source}) => {
    const userId = String(payment.userId || "");
    if (!userId) throw new PaymentFlaggedError("Top-up payment has no userId");

    const walletRef = db.collection("wallets").doc(userId);
    const legacyTxRef = walletRef.collection("transactions").doc(reference);

    // ---- reads ----
    const [walletSnap, legacyTxSnap] = await Promise.all([t.get(walletRef), t.get(legacyTxRef)]);
    const currentBalance = Number(walletSnap.data()?.balance) || 0;
    const amountNaira = transaction.amountKobo / 100;

    // Credited by the pre-ledger verifyWalletTopUp: never credit twice, and
    // leave it to the Phase 5 opening balance instead of journaling it now.
    if (legacyTxSnap.exists) {
      return {result: {userId, amount: amountNaira, balance: currentBalance, legacy: true}};
    }

    await postJournal(db, t, {
      journalId: `paystack:charge:${reference}`,
      type: "wallet_topup",
      description: `Wallet top-up of ₦${amountNaira.toLocaleString("en-NG")}`,
      entries: chargeLedgerEntries(transaction, userWalletAccount(userId)),
      actor: {type: "system", id: `paystack:${source}`},
      refs: {paystackReference: reference, userId},
    });

    // ---- writes (legacy wallet, still what the apps display) ----
    const newBalance = currentBalance + amountNaira;
    const now = FieldValue.serverTimestamp();
    if (!walletSnap.exists) {
      t.set(walletRef, {
        userId,
        balance: newBalance,
        pendingBalance: 0,
        totalEarnings: 0,
        totalSpending: 0,
        totalWithdrawn: 0,
        currency: "NGN",
        createdAt: now,
        updatedAt: now,
      });
    } else {
      t.update(walletRef, {balance: newBalance, updatedAt: now});
    }
    t.set(legacyTxRef, {
      id: reference,
      userId,
      type: "top_up",
      direction: "credit",
      amount: amountNaira,
      balanceBefore: currentBalance,
      balanceAfter: newBalance,
      currency: "NGN",
      status: "completed",
      title: "Wallet Top-up",
      description: `Funded ₦${amountNaira.toLocaleString("en-NG")} via Paystack`,
      reference,
      createdAt: now,
    });

    const onCredited = hooks.onCredited;
    return {
      result: {userId, amount: amountNaira, balance: newBalance},
      afterCommit: onCredited ? () => onCredited(userId, amountNaira, newBalance, reference) : undefined,
    };
  };
}
