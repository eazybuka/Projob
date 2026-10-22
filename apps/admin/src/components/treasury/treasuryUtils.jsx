// Shared helpers for the treasury components. Ledger amounts arrive in kobo.
export const formatNaira = (amount) => {
    const num = Number(amount) || 0;
    return new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "NGN",
        minimumFractionDigits: 2,
    }).format(num);
};

export const formatKobo = (kobo) => formatNaira((Number(kobo) || 0) / 100);

/** Firestore Timestamp, ISO string or millis → "21 Oct 2026, 14:05". */
export const formatDate = (value) => {
    if (!value) return "—";
    const date = typeof value?.toDate === "function" ? value.toDate() : new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

/** Platform accounts, keyed by the code getTreasuryOverview returns. */
export const PLATFORM_ACCOUNTS = {
    paystackClearing: { accountId: "platform:paystack_clearing", label: "Money at Paystack" },
    escrow: { accountId: "platform:escrow", label: "Escrow (orders not yet settled)" },
    commissionRevenue: { accountId: "platform:commission_revenue", label: "Commission revenue" },
    vatPayable: { accountId: "platform:vat_payable", label: "VAT owed to FIRS" },
    paystackFees: { accountId: "platform:paystack_fees", label: "Paystack fees paid" },
    payoutsInTransit: { accountId: "platform:payouts_in_transit", label: "Payouts in transit" },
    refundsInTransit: { accountId: "platform:refunds_in_transit", label: "Refunds in transit" },
    openingBalanceEquity: { accountId: "platform:opening_balance_equity", label: "Opening balances (pre-ledger)" },
};

/** "user:abc:wallet" → "Wallet · abc"; platform ids → their label. */
export const accountLabel = (accountId = "") => {
    const platform = Object.values(PLATFORM_ACCOUNTS).find((a) => a.accountId === accountId);
    if (platform) return platform.label;
    const m = /^(user|provider):([^:]+):(wallet|pending)$/.exec(accountId);
    if (m) return `${m[3] === "wallet" ? "Wallet" : "Held earnings"} · ${m[2]}`;
    return accountId;
};

export const StatusBadge = ({ status }) => {
    const config = {
        open: { label: "Open", cls: "bg-red-50 text-red-700 border-red-200" },
        resolved: { label: "Resolved", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
        proposed: { label: "Awaiting approval", cls: "bg-amber-50 text-amber-700 border-amber-200" },
        approved: { label: "Approved", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
        rejected: { label: "Rejected", cls: "bg-gray-100 text-gray-600 border-gray-200" },
        pending: { label: "Awaiting admin", cls: "bg-amber-50 text-amber-700 border-amber-200" },
        processing: { label: "At Paystack", cls: "bg-blue-50 text-blue-700 border-blue-200" },
        transfer_error: { label: "Transfer error", cls: "bg-red-50 text-red-700 border-red-200" },
        awaiting_otp: { label: "Needs OTP", cls: "bg-orange-50 text-orange-700 border-orange-200" },
        completed: { label: "Paid", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
        failed: { label: "Failed", cls: "bg-red-50 text-red-700 border-red-200" },
        reversed: { label: "Reversed", cls: "bg-purple-50 text-purple-700 border-purple-200" },
    };
    const c = config[status] || { label: status, cls: "bg-gray-100 text-gray-600 border-gray-200" };
    return (
        <span className={`inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full border ${c.cls}`}>
            {c.label}
        </span>
    );
};

/** A firebase callable error → the message the function threw. */
export const errorMessage = (err) => err?.message?.replace(/^FirebaseError:\s*/, "") || "Something went wrong";
