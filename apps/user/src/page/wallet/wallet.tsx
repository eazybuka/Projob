import { useState, useEffect, useMemo } from "react";
import { Header } from "@/components/ui/header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    Wallet,
    ArrowUpRight,
    ArrowDownLeft,
    Eye,
    EyeOff,
    Plus,
    Search,
    Copy,
    Check,
    CreditCard,
    TrendingDown,
    Receipt,
} from "lucide-react";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { useAuth } from "@/context/auth-context";
import { db, functions } from "@/config/firebase";
import { doc, collection, onSnapshot, query, orderBy, where, type DocumentData, type Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { toast } from "sonner";
import { z } from "zod";
import { TOP_UP_MIN, nairaAmount } from "@/lib/validation";

const topUpSchema = z.object({ amount: nairaAmount({ min: TOP_UP_MIN }) });

interface WalletTransaction {
    id: string;
    type: string;
    direction: "credit" | "debit";
    amount: number;
    balanceBefore?: number;
    balanceAfter?: number;
    currency?: string;
    status: "completed" | "pending" | "cancelled" | "failed";
    title?: string;
    description?: string;
    reference?: string;
    orderId?: string;
    createdAt?: any;
    metadata?: any;
    // "card": paid straight through Paystack, never touched the wallet balance.
    source?: "card";
}

// Card payments live in `payments`, not the wallet's history: list them so the
// customer sees everything they paid for. Top-ups already have a wallet row.
const CARD_PURPOSE_TITLES: Record<string, string> = {
    marketplace: "Marketplace Order",
    service: "Service Booking",
    ticket: "Event Tickets",
    course: "Course Enrollment",
    consultation: "Consultation Booking",
};

const toMillis = (raw: unknown) => {
    if (!raw) return 0;
    if (typeof (raw as Timestamp).toMillis === "function") return (raw as Timestamp).toMillis();
    return new Date(raw as string).getTime() || 0;
};

function cardPaymentRow(id: string, p: DocumentData): WalletTransaction | null {
    const purpose = String(p.purpose || p.paymentType || p.type || (p.requestId ? "service" : ""));
    if (purpose === "wallet_topup") return null;
    return {
        id,
        type: "card_payment",
        direction: "debit",
        amount: Number(p.amount) || (Number(p.amountKobo) || 0) / 100,
        currency: "NGN",
        status: "completed",
        title: CARD_PURPOSE_TITLES[purpose] || "Card Payment",
        description: p.courseTitle ? `${p.courseTitle} · Paid by card` : "Paid by card via Paystack",
        reference: p.reference || id,
        orderId: p.orderId || p.orderIds?.[0],
        createdAt: p.verifiedAt || p.createdAt,
        source: "card",
    };
}

export function WalletPage() {
    const { user } = useAuth();
    const userId = user?.uid;

    const [balance, setBalance] = useState<number>(0);
    const [totalSpending, setTotalSpending] = useState<number>(0);
    const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([]);
    const [cardPayments, setCardPayments] = useState<WalletTransaction[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [showBalance, setShowBalance] = useState<boolean>(true);

    // Top-Up Dialog state
    const [topUpOpen, setTopUpOpen] = useState<boolean>(false);
    const [topUpAmount, setTopUpAmount] = useState<string>("5000");
    const [isTopUpLoading, setIsTopUpLoading] = useState<boolean>(false);
    const [topUpError, setTopUpError] = useState<string>("");
    const topUpValid = topUpSchema.safeParse({ amount: topUpAmount }).success;

    // Filter and Search
    const [filterTab, setFilterTab] = useState<"all" | "credits" | "debits">("all");
    const [searchQuery, setSearchQuery] = useState<string>("");

    // Receipt Dialog
    const [selectedTx, setSelectedTx] = useState<WalletTransaction | null>(null);
    const [copiedRef, setCopiedRef] = useState<boolean>(false);

    const PRESET_AMOUNTS = [1000, 2500, 5000, 10000, 20000, 50000];

    useEffect(() => {
        if (!userId) {
            setLoading(false);
            return;
        }

        // 1. Real-time listener on wallet doc
        const walletRef = doc(db, "wallets", userId);
        const unsubWallet = onSnapshot(
            walletRef,
            (snap) => {
                if (snap.exists()) {
                    const data = snap.data();
                    setBalance(Number(data.balance) || 0);
                    setTotalSpending(Number(data.totalSpending) || 0);
                } else {
                    setBalance(0);
                    setTotalSpending(0);
                }
                setLoading(false);
            },
            (error) => {
                console.error("Error listening to wallet:", error);
                setLoading(false);
            }
        );

        // 2. Real-time listener on transactions subcollection
        const txRef = collection(db, "wallets", userId, "transactions");
        const txQuery = query(txRef, orderBy("createdAt", "desc"));
        const unsubTx = onSnapshot(
            txQuery,
            (snap) => {
                const list: WalletTransaction[] = snap.docs.map((d) => ({
                    id: d.id,
                    ...d.data(),
                })) as WalletTransaction[];
                setWalletTransactions(list);
            },
            (error) => {
                console.error("Error listening to wallet transactions:", error);
            }
        );

        // 3. Real-time listener on the user's confirmed card payments
        const cardQuery = query(
            collection(db, "payments"),
            where("userId", "==", userId),
            where("status", "==", "success")
        );
        const unsubCard = onSnapshot(
            cardQuery,
            (snap) => {
                setCardPayments(
                    snap.docs
                        .map((d) => cardPaymentRow(d.id, d.data()))
                        .filter((row): row is WalletTransaction => row !== null)
                );
            },
            (error) => {
                console.error("Error listening to card payments:", error);
            }
        );

        return () => {
            unsubWallet();
            unsubTx();
            unsubCard();
        };
    }, [userId]);

    const transactions = useMemo(
        () => [...walletTransactions, ...cardPayments].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)),
        [walletTransactions, cardPayments]
    );

    // Filtered transactions
    const filteredTransactions = useMemo(() => {
        return transactions.filter((tx) => {
            const matchesTab =
                filterTab === "all" ||
                (filterTab === "credits" && tx.direction === "credit") ||
                (filterTab === "debits" && tx.direction === "debit");

            const q = searchQuery.toLowerCase().trim();
            const matchesSearch =
                !q ||
                (tx.title && tx.title.toLowerCase().includes(q)) ||
                (tx.description && tx.description.toLowerCase().includes(q)) ||
                (tx.reference && tx.reference.toLowerCase().includes(q)) ||
                (tx.type && tx.type.toLowerCase().includes(q));

            return matchesTab && matchesSearch;
        });
    }, [transactions, filterTab, searchQuery]);

    // The wallet's totalSpending counter only moves for wallet-paid purchases,
    // so add the card payments on top.
    const lifetimeSpending = useMemo(
        () => totalSpending + cardPayments.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0),
        [totalSpending, cardPayments]
    );

    // Total top ups
    const totalFunded = useMemo(() => {
        return transactions
            .filter((tx) => tx.direction === "credit" && tx.status === "completed")
            .reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
    }, [transactions]);

    const handleInitiateTopUp = async () => {
        const parsed = topUpSchema.safeParse({ amount: topUpAmount });
        if (!parsed.success) {
            const message = parsed.error.issues[0]?.message || "Enter a valid amount";
            setTopUpError(message);
            toast.error(message);
            return;
        }
        setTopUpError("");
        const num = parsed.data.amount;

        setIsTopUpLoading(true);
        try {
            const topUpFn = httpsCallable<
                { amount: number; origin: string },
                { success: boolean; authorization_url: string; reference: string }
            >(functions, "initializeWalletTopUp");

            const result = await topUpFn({
                amount: num,
                origin: window.location.origin,
            });

            if (result.data?.authorization_url) {
                toast.success("Redirecting to Paystack checkout...");
                window.location.href = result.data.authorization_url;
            } else {
                throw new Error("Failed to obtain Paystack checkout URL");
            }
        } catch (error: any) {
            console.error("Top-up initialization error:", error);
            toast.error(error.message || "Failed to initialize wallet top up");
            setIsTopUpLoading(false);
        }
    };

    const handleCopyReference = (ref?: string) => {
        if (!ref) return;
        navigator.clipboard.writeText(ref);
        setCopiedRef(true);
        toast.success("Reference copied to clipboard");
        setTimeout(() => setCopiedRef(false), 2000);
    };

    const formatTimestamp = (raw: any) => {
        if (!raw) return "—";
        const d = raw.toDate ? raw.toDate() : new Date(raw);
        if (isNaN(d.getTime())) return "—";
        return d.toLocaleDateString("en-NG", {
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        });
    };

    return (
        <div className="w-full min-h-screen pb-16 px-2.5 sm:px-4 md:px-6">
            {/* Header */}
            <Header leftSide={<h1 className="text-2xl font-bold text-gray-900 whitespace-nowrap">My Wallet</h1>} />
            <p className="text-sm text-gray-500 -mt-3 mb-6">
                Manage your funds, view live balance, and enjoy instant checkout across all EazyBuka services.
            </p>

            {/* Top Cards Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
                {/* Available Balance Hero Card */}
                <Card className="lg:col-span-2 relative overflow-hidden bg-gradient-to-br from-gray-900 via-gray-800 to-amber-950 text-white border-0 shadow-xl rounded-2xl">
                    <div className="absolute top-0 right-0 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
                    <CardContent className="p-4 sm:p-7 relative z-10 flex flex-col justify-between h-full min-h-[200px]">
                        <div>
                            <div className="flex items-center justify-between">
                                <span className="flex items-center gap-2 text-xs font-semibold tracking-wider uppercase text-amber-400">
                                    <Wallet className="w-4 h-4" />
                                    Available Liquid Balance
                                </span>
                                <button
                                    onClick={() => setShowBalance(!showBalance)}
                                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-gray-300 transition-colors"
                                    title={showBalance ? "Hide balance" : "Show balance"}
                                >
                                    {showBalance ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                            </div>

                            <div className="mt-3">
                                <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                                    {loading ? (
                                        <span className="text-gray-400">Loading...</span>
                                    ) : showBalance ? (
                                        `₦${balance.toLocaleString("en-NG")}`
                                    ) : (
                                        "₦ ••••••••"
                                    )}
                                </h1>
                                <p className="text-xs text-gray-400 mt-1">
                                    Ready for instant bookings, course enrollment, and event tickets.
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-3 mt-6 pt-4 border-t border-white/10">
                            <Button
                                onClick={() => setTopUpOpen(true)}
                                className="bg-[#FFDB58] hover:bg-[#E6C34F] text-gray-950 font-bold px-6 shadow-md transition-all hover:scale-[1.02] active:scale-[0.98]"
                            >
                                <Plus className="w-4 h-4 mr-1.5" />
                                Top Up Wallet
                            </Button>
                        </div>
                    </CardContent>
                </Card>

                {/* Lifetime Stats Card */}
                <div className="flex flex-col gap-4">
                    <Card className="border shadow-sm rounded-xl">
                        <CardContent className="p-5 flex items-center justify-between">
                            <div>
                                <span className="text-xs text-gray-500 font-medium flex items-center gap-1.5">
                                    <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
                                    Total Spending
                                </span>
                                <p className="text-xl font-bold text-gray-900 mt-1">
                                    ₦{lifetimeSpending.toLocaleString("en-NG")}
                                </p>
                                <span className="text-[11px] text-gray-400">Services & Orders</span>
                            </div>
                            <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600">
                                <TrendingDown className="w-5 h-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <Card className="border shadow-sm rounded-xl">
                        <CardContent className="p-5 flex items-center justify-between">
                            <div>
                                <span className="text-xs text-gray-500 font-medium flex items-center gap-1.5">
                                    <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500" />
                                    Total Top-Ups
                                </span>
                                <p className="text-xl font-bold text-gray-900 mt-1">
                                    ₦{totalFunded.toLocaleString("en-NG")}
                                </p>
                                <span className="text-[11px] text-emerald-600">Funded via Paystack</span>
                            </div>
                            <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
                                <CreditCard className="w-5 h-5" />
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Transactions Section */}
            <div className="bg-white rounded-2xl border shadow-sm p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b">
                    <div>
                        <h2 className="text-lg font-bold text-gray-900">Transaction History</h2>
                        <p className="text-xs text-gray-500">Live ledger of all your top-ups, wallet and card payments, and refunds.</p>
                    </div>

                    {/* Filter and Search Bar */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                        <div className="relative min-w-[220px]">
                            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <Input
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search transactions..."
                                className="pl-9 h-9 text-xs"
                            />
                        </div>

                        <div className="flex bg-gray-100 p-1 rounded-lg">
                            {(["all", "credits", "debits"] as const).map((tab) => (
                                <button
                                    key={tab}
                                    onClick={() => setFilterTab(tab)}
                                    className={`px-3 py-1 text-xs font-semibold rounded-md capitalize transition-all ${
                                        filterTab === tab
                                            ? "bg-white text-gray-900 shadow-sm"
                                            : "text-gray-500 hover:text-gray-900"
                                    }`}
                                >
                                    {tab === "all" ? "All" : tab === "credits" ? "Top-ups" : "Payments"}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Table or Empty State */}
                <div className="mt-4 overflow-x-auto">
                    {filteredTransactions.length === 0 ? (
                        <div className="py-14 text-center">
                            <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 flex items-center justify-center text-amber-500 mb-3">
                                <Receipt className="w-6 h-6" />
                            </div>
                            <h3 className="text-sm font-semibold text-gray-800">No transactions found</h3>
                            <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                                {searchQuery || filterTab !== "all"
                                    ? "No results matching your filters. Try clearing your search."
                                    : "You haven't made any wallet transactions yet. Top up your wallet to get started."}
                            </p>
                            {!searchQuery && filterTab === "all" && (
                                <Button
                                    onClick={() => setTopUpOpen(true)}
                                    variant="outline"
                                    size="sm"
                                    className="mt-4 text-xs font-semibold text-amber-600 border-amber-300 hover:bg-amber-50"
                                >
                                    <Plus className="w-3.5 h-3.5 mr-1" />
                                    Top Up Now
                                </Button>
                            )}
                        </div>
                    ) : (
                        <table className="w-full text-left text-sm">
                            <thead>
                                <tr className="border-b text-xs uppercase text-gray-400 font-semibold tracking-wider">
                                    <th className="py-3 px-3">Type</th>
                                    <th className="py-3 px-3">Description</th>
                                    <th className="py-3 px-3">Date</th>
                                    <th className="py-3 px-3">Amount</th>
                                    <th className="py-3 px-3">Status</th>
                                    <th className="py-3 px-3 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {filteredTransactions.map((tx) => {
                                    const isCredit = tx.direction === "credit";
                                    return (
                                        <tr
                                            key={tx.id}
                                            onClick={() => setSelectedTx(tx)}
                                            className="hover:bg-gray-50/80 cursor-pointer transition-colors group"
                                        >
                                            <td className="py-3 px-3">
                                                <div className="flex items-center gap-2.5">
                                                    <div
                                                        className={`w-8 h-8 rounded-full flex items-center justify-center ${
                                                            isCredit
                                                                ? "bg-emerald-100 text-emerald-600"
                                                                : "bg-gray-100 text-gray-600"
                                                        }`}
                                                    >
                                                        {isCredit ? (
                                                            <ArrowDownLeft className="w-4 h-4" />
                                                        ) : (
                                                            <ArrowUpRight className="w-4 h-4" />
                                                        )}
                                                    </div>
                                                    <span className="text-xs font-semibold text-gray-800 capitalize">
                                                        {tx.type.replace(/_/g, " ")}
                                                    </span>
                                                </div>
                                            </td>

                                            <td className="py-3 px-3">
                                                <p className="font-medium text-gray-900 text-xs">
                                                    {tx.title || "Wallet Transaction"}
                                                </p>
                                                <p className="text-[11px] text-gray-500 truncate max-w-[200px]">
                                                    {tx.description || tx.reference || "—"}
                                                </p>
                                            </td>

                                            <td className="py-3 px-3 text-xs text-gray-500 whitespace-nowrap">
                                                {formatTimestamp(tx.createdAt)}
                                            </td>

                                            <td className="py-3 px-3 whitespace-nowrap">
                                                <span
                                                    className={`font-bold font-mono text-sm ${
                                                        isCredit ? "text-emerald-600" : "text-gray-900"
                                                    }`}
                                                >
                                                    {isCredit ? "+" : "-"}₦{Number(tx.amount || 0).toLocaleString("en-NG")}
                                                </span>
                                            </td>

                                            <td className="py-3 px-3">
                                                <Badge
                                                    variant="outline"
                                                    className={`text-[10px] capitalize px-2 py-0.5 font-semibold ${
                                                        tx.status === "completed"
                                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                            : tx.status === "pending"
                                                            ? "bg-amber-50 text-amber-700 border-amber-200"
                                                            : "bg-rose-50 text-rose-700 border-rose-200"
                                                    }`}
                                                >
                                                    {tx.status}
                                                </Badge>
                                            </td>

                                            <td className="py-3 px-3 text-right">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="text-xs text-gray-500 group-hover:text-amber-600"
                                                >
                                                    Receipt
                                                </Button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>

            {/* Top-up Dialog Modal */}
            <Dialog open={topUpOpen} onOpenChange={setTopUpOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="text-lg font-bold flex items-center gap-2">
                            <Wallet className="w-5 h-5 text-amber-500" />
                            Top Up EazyBuka Wallet
                        </DialogTitle>
                        <DialogDescription className="text-xs">
                            Add funds to your wallet instantly using Paystack (Card, Bank Transfer, USSD).
                        </DialogDescription>
                    </DialogHeader>

                    <div className="py-4 space-y-4">
                        <div>
                            <label className="text-xs font-semibold text-gray-700 block mb-2">
                                Select Quick Amount
                            </label>
                            <div className="grid grid-cols-3 gap-2">
                                {PRESET_AMOUNTS.map((amt) => (
                                    <button
                                        key={amt}
                                        type="button"
                                        onClick={() => { setTopUpAmount(String(amt)); setTopUpError(""); }}
                                        className={`py-2 px-3 text-xs font-bold rounded-lg border transition-all ${
                                            topUpAmount === String(amt)
                                                ? "border-amber-500 bg-amber-50 text-amber-900 shadow-sm"
                                                : "border-gray-200 hover:border-gray-300 text-gray-700"
                                        }`}
                                    >
                                        ₦{amt.toLocaleString()}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <label className="text-xs font-semibold text-gray-700 block mb-1.5">
                                Or Enter Custom Amount (₦)
                            </label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-gray-400">
                                    ₦
                                </span>
                                <Input
                                    type="number"
                                    min="100"
                                    value={topUpAmount}
                                    onChange={(e) => {
                                        setTopUpAmount(e.target.value);
                                        setTopUpError("");
                                    }}
                                    placeholder="e.g. 15000"
                                    className="pl-8 font-semibold text-base"
                                />
                            </div>
                            {topUpError && <p className="text-[11px] font-semibold text-red-600 mt-1">{topUpError}</p>}
                            <span className="text-[11px] text-gray-400 mt-1 block">
                                Minimum top-up amount is ₦100.
                            </span>
                        </div>

                        <div className="p-3 bg-amber-50/70 border border-amber-200/60 rounded-xl text-xs text-amber-900 flex items-start gap-2">
                            <CreditCard className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                            <p>
                                Payments are securely processed via <strong>Paystack</strong>. Your wallet will be
                                credited immediately upon confirmation.
                            </p>
                        </div>
                    </div>

                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button
                            variant="outline"
                            onClick={() => setTopUpOpen(false)}
                            disabled={isTopUpLoading}
                        >
                            Cancel
                        </Button>
                        <Button
                            onClick={handleInitiateTopUp}
                            disabled={isTopUpLoading || !topUpValid}
                            className="bg-[#FFDB58] hover:bg-[#E6C34F] text-gray-950 font-bold"
                        >
                            {isTopUpLoading ? (
                                <>
                                    <MiniSpinner size="sm" className="mr-2" />
                                    Connecting Paystack...
                                </>
                            ) : (
                                `Proceed to Pay ₦${Number(topUpAmount || 0).toLocaleString("en-NG")}`
                            )}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Transaction Receipt Modal */}
            <Dialog open={!!selectedTx} onOpenChange={(open) => !open && setSelectedTx(null)}>
                {selectedTx && (
                    <DialogContent className="sm:max-w-md">
                        <DialogHeader>
                            <DialogTitle className="text-lg font-bold flex items-center justify-between">
                                <span>Transaction Receipt</span>
                                <Badge
                                    variant="outline"
                                    className={`capitalize text-xs font-semibold ${
                                        selectedTx.status === "completed"
                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                            : selectedTx.status === "pending"
                                            ? "bg-amber-50 text-amber-700 border-amber-200"
                                            : "bg-rose-50 text-rose-700 border-rose-200"
                                    }`}
                                >
                                    {selectedTx.status}
                                </Badge>
                            </DialogTitle>
                        </DialogHeader>

                        <div className="py-4 space-y-4">
                            <div className="p-4 rounded-xl bg-gray-50 border text-center">
                                <span className="text-xs text-gray-500 uppercase tracking-wider font-semibold">
                                    Transaction Amount
                                </span>
                                <h2
                                    className={`text-2xl font-extrabold mt-1 font-mono ${
                                        selectedTx.direction === "credit" ? "text-emerald-600" : "text-gray-900"
                                    }`}
                                >
                                    {selectedTx.direction === "credit" ? "+" : "-"}₦
                                    {Number(selectedTx.amount || 0).toLocaleString("en-NG")}
                                </h2>
                                <p className="text-xs text-gray-600 font-medium mt-1">
                                    {selectedTx.title || "EazyBuka Wallet Activity"}
                                </p>
                            </div>

                            <div className="space-y-2.5 text-xs">
                                <div className="flex justify-between py-1.5 border-b">
                                    <span className="text-gray-500">Transaction Type</span>
                                    <span className="font-semibold text-gray-900 capitalize">
                                        {selectedTx.type.replace(/_/g, " ")}
                                    </span>
                                </div>
                                <div className="flex justify-between py-1.5 border-b">
                                    <span className="text-gray-500">Date & Time</span>
                                    <span className="font-semibold text-gray-900">
                                        {formatTimestamp(selectedTx.createdAt)}
                                    </span>
                                </div>
                                {selectedTx.source === "card" && (
                                    <div className="flex justify-between py-1.5 border-b">
                                        <span className="text-gray-500">Paid With</span>
                                        <span className="font-semibold text-gray-900">Card (Paystack) · wallet not charged</span>
                                    </div>
                                )}
                                {selectedTx.balanceAfter !== undefined && (
                                    <div className="flex justify-between py-1.5 border-b">
                                        <span className="text-gray-500">Balance After Transaction</span>
                                        <span className="font-semibold text-gray-900 font-mono">
                                            ₦{Number(selectedTx.balanceAfter).toLocaleString("en-NG")}
                                        </span>
                                    </div>
                                )}
                                <div className="flex justify-between items-center py-1.5 border-b">
                                    <span className="text-gray-500">Reference ID</span>
                                    <div className="flex items-center gap-1.5">
                                        <span className="font-mono text-gray-700 max-w-[160px] truncate">
                                            {selectedTx.reference || selectedTx.id}
                                        </span>
                                        <button
                                            onClick={() => handleCopyReference(selectedTx.reference || selectedTx.id)}
                                            className="p-1 hover:bg-gray-200 rounded text-gray-500 transition-colors"
                                            title="Copy reference"
                                        >
                                            {copiedRef ? (
                                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                            ) : (
                                                <Copy className="w-3.5 h-3.5" />
                                            )}
                                        </button>
                                    </div>
                                </div>
                                {selectedTx.description && (
                                    <div className="py-1.5">
                                        <span className="text-gray-500 block mb-1">Details</span>
                                        <p className="text-gray-800 bg-gray-50 p-2.5 rounded-lg border">
                                            {selectedTx.description}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>

                        <DialogFooter>
                            <Button
                                className="w-full"
                                variant="outline"
                                onClick={() => setSelectedTx(null)}
                            >
                                Close Receipt
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                )}
            </Dialog>
        </div>
    );
}

export default WalletPage;
