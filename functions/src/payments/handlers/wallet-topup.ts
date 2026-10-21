// Wallet top-up: Paystack charge → customer wallet.
//
// Credits the ledger wallet and the balance the apps show in one movement
// (see payments/wallets.ts), like every other wallet change.

import {userWalletAccount} from "../ledger/index.js";
import {moveMoney} from "../wallets.js";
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

    // Credited by the pre-ledger verifyWalletTopUp: never credit twice. The
    // wallet's opening balance (payments/wallets.ts) already covers it.
    if (legacyTxSnap.exists) {
      return {result: {userId, amount: amountNaira, balance: currentBalance, legacy: true}};
    }

    // Paystack clearing → the customer's wallet (ledger and the balance the app shows).
    const moved = await moveMoney(db, t, {
      journalId: `paystack:charge:${reference}`,
      type: "wallet_topup",
      description: `Wallet top-up of ₦${amountNaira.toLocaleString("en-NG")}`,
      entries: chargeLedgerEntries(transaction, userWalletAccount(userId)),
      actor: {type: "system", id: `paystack:${source}`},
      refs: {paystackReference: reference, userId},
      wallets: [{
        uid: userId,
        balanceDelta: amountNaira,
        record: {
          type: "top_up",
          title: "Wallet Top-up",
          description: `Funded ₦${amountNaira.toLocaleString("en-NG")} via Paystack`,
          reference,
        },
      }],
    });
    const newBalance = moved.balances[userId]?.after ?? currentBalance + amountNaira;

    const onCredited = hooks.onCredited;
    return {
      result: {userId, amount: amountNaira, balance: newBalance},
      afterCommit: onCredited ? () => onCredited(userId, amountNaira, newBalance, reference) : undefined,
    };
  };
}
