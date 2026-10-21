// Shared mock data and utility for treasury components
export const formatNaira = (amount) => {
    const num = Number(amount) || 0;
    return new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "NGN",
        minimumFractionDigits: 2,
    }).format(num);
};

export const MOCK_COMMISSION_TXN = [
    { id: "TXN-001", ref: "PS_ref_2a3b4c", description: "Service Fee - Order #8821", type: "credit", amount: 4500, date: "2026-10-18", status: "settled" },
    { id: "TXN-002", ref: "PS_ref_5d6e7f", description: "Platform Commission - Course Sale", type: "credit", amount: 12000, date: "2026-10-17", status: "settled" },
    { id: "TXN-003", ref: "PS_ref_8g9h0i", description: "Commission Adjustment", type: "debit", amount: 800, date: "2026-10-17", status: "settled" },
    { id: "TXN-004", ref: "PS_ref_1j2k3l", description: "Service Fee - Event Booking #112", type: "credit", amount: 6750, date: "2026-10-16", status: "pending" },
    { id: "TXN-005", ref: "PS_ref_4m5n6o", description: "Platform Commission - Marketplace", type: "credit", amount: 9200, date: "2026-10-15", status: "settled" },
    { id: "TXN-006", ref: "PS_ref_7p8q9r", description: "Service Fee - Order #8799", type: "credit", amount: 3300, date: "2026-10-14", status: "failed" },
];

export const MOCK_DISPUTE_TXN = [
    { id: "DSP-001", ref: "DSP_2a3b4c", description: "Dispute Hold - Order #8801", party: "John Adeyemi", type: "hold", amount: 25000, date: "2026-10-18", status: "held", resolution: "pending" },
    { id: "DSP-002", ref: "DSP_5d6e7f", description: "Dispute Hold - Service #445", party: "Amaka Okonkwo", type: "hold", amount: 8500, date: "2026-10-16", status: "held", resolution: "under_review" },
    { id: "DSP-003", ref: "DSP_8g9h0i", description: "Resolved - Refund to User", party: "Chidi Nwankwo", type: "release", amount: 15000, date: "2026-10-14", status: "released", resolution: "refunded" },
    { id: "DSP-004", ref: "DSP_1j2k3l", description: "Resolved - Released to Provider", party: "Fatima Bello", type: "release", amount: 32000, date: "2026-10-12", status: "released", resolution: "awarded" },
    { id: "DSP-005", ref: "DSP_4m5n6o", description: "Dispute Hold - Course #22", party: "Emeka Eze", type: "hold", amount: 19500, date: "2026-10-10", status: "held", resolution: "pending" },
];

export const MOCK_PROVIDER_PAYOUTS = [
    { id: "PAY-001", ref: "TRF_2a3b4c", provider: "Adeola Furniture Co.", bank: "GTBank •••• 4421", amount: 85000, fee: 53, net: 84947, date: "2026-10-18", status: "success" },
    { id: "PAY-002", ref: "TRF_5d6e7f", provider: "Lagos Skills Hub", bank: "Zenith •••• 7789", amount: 42000, fee: 53, net: 41947, date: "2026-10-18", status: "success" },
    { id: "PAY-003", ref: "TRF_8g9h0i", provider: "ProfessionalPro Events", bank: "UBA •••• 2234", amount: 120000, fee: 53, net: 119947, date: "2026-10-17", status: "pending" },
    { id: "PAY-004", ref: "TRF_1j2k3l", provider: "Kemi Cleaning Services", bank: "First Bank •••• 9901", amount: 28500, fee: 53, net: 28447, date: "2026-10-17", status: "failed" },
    { id: "PAY-005", ref: "TRF_4m5n6o", provider: "AbujaTech Field Experts", bank: "Access •••• 5578", amount: 67000, fee: 53, net: 66947, date: "2026-10-16", status: "success" },
    { id: "PAY-006", ref: "TRF_7p8q9r", provider: "Victor Construction", bank: "Wema •••• 3312", amount: 95000, fee: 53, net: 94947, date: "2026-10-16", status: "success" },
];

export const StatusBadge = ({ status }) => {
    const config = {
        settled: { label: "Settled", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
        success: { label: "Success", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
        pending: { label: "Pending", cls: "bg-amber-50 text-amber-700 border-amber-200" },
        held: { label: "Held", cls: "bg-orange-50 text-orange-700 border-orange-200" },
        under_review: { label: "Under Review", cls: "bg-blue-50 text-blue-700 border-blue-200" },
        released: { label: "Released", cls: "bg-purple-50 text-purple-700 border-purple-200" },
        failed: { label: "Failed", cls: "bg-red-50 text-red-700 border-red-200" },
        refunded: { label: "Refunded", cls: "bg-purple-50 text-purple-700 border-purple-200" },
        awarded: { label: "Awarded", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    };
    const c = config[status] || { label: status, cls: "bg-gray-100 text-gray-600 border-gray-200" };
    return (
        <span className={`inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full border ${c.cls}`}>
            {c.label}
        </span>
    );
};
