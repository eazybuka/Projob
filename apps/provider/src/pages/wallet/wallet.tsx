import { useEffect, useState } from "react";
import { Header } from "@/components/ui/header.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { DataTable } from "@/components/ui/table.tsx";
import { useWalletColumns } from "@/lib/table/columns.tsx";
import { useNavigate } from "react-router-dom";
import { getAuth } from "firebase/auth";
import { doc, collection, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import { Wallet, TrendingUp, ArrowDownLeft, ArrowUpRight, Clock } from "lucide-react";
import type { WalletProps } from "../../../interfaces/interfaces.ts";

function WalletPage() {
    const navigate = useNavigate();
    const auth = getAuth();
    const providerId = auth.currentUser?.uid;
    const walletColumns = useWalletColumns();

    const [balance, setBalance] = useState<number>(0);
    const [pendingBalance, setPendingBalance] = useState<number>(0);
    // Earnings from settled orders wait 48 hours before they can be withdrawn.
    const [heldEarnings, setHeldEarnings] = useState<number>(0);
    const [totalEarnings, setTotalEarnings] = useState<number>(0);
    const [transactions, setTransactions] = useState<WalletProps[]>([]);
    const [loading, setLoading] = useState<boolean>(true);

    useEffect(() => {
        if (!providerId) {
            setLoading(false);
            return;
        }

        // 1. Listen to main wallet document
        const walletRef = doc(db, "wallets", providerId);
        const unsubWallet = onSnapshot(walletRef, (snap) => {
            if (snap.exists()) {
                const data = snap.data();
                setBalance(Number(data.balance) || 0);
                setPendingBalance(Number(data.pendingBalance) || 0);
                setHeldEarnings(Number(data.heldEarnings) || 0);
                setTotalEarnings(Number(data.totalEarnings) || 0);
            } else {
                setBalance(0);
                setPendingBalance(0);
                setTotalEarnings(0);
            }
            setLoading(false);
        }, (err) => {
            console.error("Error listening to wallet:", err);
            setLoading(false);
        });

        // 2. Listen to transactions subcollection
        const txRef = collection(db, "wallets", providerId, "transactions");
        const unsubTx = onSnapshot(txRef, (snap) => {
            const txList: WalletProps[] = snap.docs.map((d) => {
                const item = d.data();
                const createdAtDate = item.createdAt?.toDate ? item.createdAt.toDate() : new Date();
                const isCredit = item.direction === "credit" || item.type === "topup" || item.type === "service_payout" || item.type === "withdrawal_refund";
                const prefix = isCredit ? "+" : "-";

                return {
                    id: d.id,
                    description: item.title || item.description || (item.type === "service_payout" ? "Service Order Payout" : item.type === "withdrawal" ? "Withdrawal Request" : "Wallet Transaction"),
                    date: createdAtDate.toISOString(),
                    price: `${prefix}₦${Number(item.amount || 0).toLocaleString("en-NG")}`,
                };
            });

            // Sort newest first
            txList.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
            setTransactions(txList);
        }, (err) => {
            console.error("Error listening to transactions:", err);
        });

        return () => {
            unsubWallet();
            unsubTx();
        };
    }, [providerId]);

    return (
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12 overflow-x-hidden">
            <Header Title="My Wallet" />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <Card className="card-modern relative overflow-hidden bg-gradient-to-br from-white via-amber-50/20 to-white border-amber-200/60">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-amber-400/10 rounded-full blur-2xl pointer-events-none" />
                    <CardContent className="flex items-center justify-between p-4 sm:p-6 relative">
                        <div className="flex flex-col gap-1.5">
                            <span className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
                                <Wallet className="w-3.5 h-3.5 text-amber-600" />
                                Available Balance
                            </span>
                            <p className="text-3xl font-bold text-slate-900 tracking-tight">
                                {loading ? "—" : `₦${balance.toLocaleString("en-NG")}`}
                            </p>
                            <span className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                Ready for withdrawal
                            </span>
                            {!loading && heldEarnings > 0 && (
                                <span className="text-xs text-slate-500 font-medium flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-slate-400" />
                                    ₦{heldEarnings.toLocaleString("en-NG")} on hold for 48 hours
                                </span>
                            )}
                        </div>
                        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-300/40 flex items-center justify-center text-amber-700 shadow-2xs">
                            <ArrowDownLeft className="w-6 h-6" />
                        </div>
                    </CardContent>
                </Card>

                <Card className="card-modern">
                    <CardContent className="flex items-center justify-between p-6">
                        <div className="flex flex-col gap-1.5">
                            <span className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-violet-500" />
                                Pending Withdrawals
                            </span>
                            <p className="text-3xl font-bold text-slate-900 tracking-tight">
                                {loading ? "—" : `₦${pendingBalance.toLocaleString("en-NG")}`}
                            </p>
                            <span className="text-xs text-violet-600 font-medium">Processing payout</span>
                        </div>
                        <div className="w-12 h-12 rounded-2xl bg-violet-500/10 border border-violet-200 flex items-center justify-center text-violet-600 shadow-2xs">
                            <Clock className="w-6 h-6" />
                        </div>
                    </CardContent>
                </Card>

                <Card className="card-modern">
                    <CardContent className="flex items-center justify-between p-6">
                        <div className="flex flex-col gap-1.5">
                            <span className="text-xs text-slate-500 font-medium flex items-center gap-1.5">
                                <TrendingUp className="w-3.5 h-3.5 text-blue-500" />
                                Total Revenue Earned
                            </span>
                            <p className="text-3xl font-bold text-slate-900 tracking-tight">
                                {loading ? "—" : `₦${totalEarnings.toLocaleString("en-NG")}`}
                            </p>
                            <span className="text-xs text-slate-500 font-medium">From completed bookings</span>
                        </div>
                        <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-200 flex items-center justify-center text-blue-600 shadow-2xs">
                            <ArrowUpRight className="w-6 h-6" />
                        </div>
                    </CardContent>
                </Card>
            </div>

            <div className="flex items-center gap-3 mt-6 sm:w-[380px]">
                <Button
                    variant="outline"
                    className="border-slate-300 text-slate-800 hover:bg-slate-100 flex-1 font-bold rounded-xl h-11 shadow-2xs transition-all"
                    onClick={() => navigate("withdraw-funds")}
                >
                    Withdraw Funds
                </Button>
            </div>

            {/* Transactions Section */}
            <div className="mt-12">
                <div className="flex items-center justify-between mb-4">
                    <div>
                        <h2 className="text-base font-bold text-slate-900">Transaction History</h2>
                        <p className="text-xs text-slate-500">Live ledger of all incoming client escrows, payouts, and withdrawals</p>
                    </div>
                    <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
                        {transactions.length} record{transactions.length === 1 ? "" : "s"}
                    </span>
                </div>

                {transactions.length === 0 && !loading ? (
                    <Card className="card-modern border-dashed border-2 border-slate-200/80 bg-white/60">
                        <CardContent className="p-10 flex flex-col items-center justify-center text-center">
                            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mb-3">
                                <Wallet className="w-6 h-6" />
                            </div>
                            <h3 className="font-bold text-slate-900 text-sm mb-1">No transactions yet</h3>
                            <p className="text-xs text-slate-500 max-w-sm">
                                Escrow payouts from completed and approved bookings will appear here automatically.
                            </p>
                        </CardContent>
                    </Card>
                ) : (
                    <div className="card-modern p-4 lg:p-6 bg-white/90">
                        <DataTable
                            data={transactions}
                            columns={walletColumns}
                            searchPlaceholder="Search transactions..."
                            getRowId={(row) => String(row.id)}
                            initialSorting={[{ id: "date", desc: true }]}
                            filters={[
                                {
                                    id: "direction",
                                    title: "Type",
                                    options: [
                                        { value: "in", label: "Money in" },
                                        { value: "out", label: "Money out" },
                                    ],
                                    getValue: (row) => (row.price.startsWith("+") ? "in" : "out"),
                                },
                            ]}
                            emptyState={{ title: "No transactions yet", description: "Payouts and withdrawals will show up here." }}
                            className="w-full"
                        />
                    </div>
                )}
            </div>
        </div>
    );
}

export default WalletPage;