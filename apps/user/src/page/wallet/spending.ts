import type { DocumentData } from "firebase/firestore";

/** What a payment record's purpose is, across the old and new field names. */
export function paymentPurpose(p: DocumentData): string {
    return String(p.purpose || p.paymentType || p.type || (p.requestId ? "service" : ""));
}

/**
 * "Total Spending" on the wallet page: what the customer paid for purchases, by wallet and by card,
 * less what was refunded to them (BUG-061). Top-ups aren't spending.
 * - wallet: the wallet's `totalSpending` (wallet-paid purchases) and `totalRefunded` (every refund
 *   credited to the wallet, whichever way the purchase was paid);
 * - payments: the customer's successful card charges; `refundedAmountKobo` is what went back to the card.
 */
export function lifetimeSpending(wallet: DocumentData | undefined, payments: DocumentData[]): number {
    let total = (Number(wallet?.totalSpending) || 0) - (Number(wallet?.totalRefunded) || 0);
    for (const p of payments) {
        if (paymentPurpose(p) === "wallet_topup") continue;
        const paid = Number(p.amount) || (Number(p.amountKobo) || 0) / 100;
        total += paid - (Number(p.refundedAmountKobo) || 0) / 100;
    }
    return Math.max(0, Math.round(total * 100) / 100);
}
