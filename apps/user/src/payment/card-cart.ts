// BUG-064: a card checkout no longer empties the cart before Paystack. The cart lines being paid
// for are remembered here, and the payment callback page removes them once the payment is
// confirmed. sessionStorage: same tab, survives the round trip to Paystack.
const KEY = "eazybuka:cart-paid-by-card";

export function rememberCartPaidByCard(cartItemIds: string[]): void {
    try { sessionStorage.setItem(KEY, JSON.stringify(cartItemIds)); } catch { /* storage blocked */ }
}

/** The remembered cart lines, forgotten as they're returned (so they're removed once). */
export function takeCartPaidByCard(): string[] {
    try {
        const ids = JSON.parse(sessionStorage.getItem(KEY) || "[]");
        sessionStorage.removeItem(KEY);
        return Array.isArray(ids) ? ids.map(String) : [];
    } catch {
        return [];
    }
}
