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
        <div className="overflow-x-hidden">
            <Header Title="My Wallet" />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <Card className="border shadow-sm">
                    <CardContent className="flex items-center justify-between p-6">
                        <div className="flex flex-col gap-1">
                            <span className="text-xs text-gray-500 font-medium flex items-center gap-1.5">
                                <Wallet className="w-3.5 h-3.5 text-amber-500" />
                                Available Balance
                            </span>
                            <p className="text-2xl font-bold text-gray-900">
                                {loading ? "—" : `₦${balance.toLocaleString("en-NG")}`}
                            </p>
                            <span className="text-[11px] text-emerald-600 font-medium">Ready for withdrawal</span>
                        </div>
                        <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                            <ArrowDownLeft className="w-6 h-6" />
                        </div>
                    </CardContent>
                </Card>

                <Card className="border shadow-sm">
                    <CardContent className="flex items-center justify-between p-6">
                        <div className="flex flex-col gap-1">
                            <span className="text-xs text-gray-500 font-medium flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-purple-500" />
                                Pending Withdrawals
                            </span>
                            <p className="text-2xl font-bold text-gray-900">
                                {loading ? "—" : `₦${pendingBalance.toLocaleString("en-NG")}`}
                            </p>
                            <span className="text-[11px] text-purple-600 font-medium">Processing payout</span>
                        </div>
                        <div className="w-12 h-12 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-600">
                            <Clock className="w-6 h-6" />
                        </div>
                    </CardContent>
                </Card>

                <Card className="border shadow-sm">
                    <CardContent className="flex items-center justify-between p-6">
                        <div className="flex flex-col gap-1">
                            <span className="text-xs text-gray-500 font-medium flex items-center gap-1.5">
                                <TrendingUp className="w-3.5 h-3.5 text-blue-500" />
                                Total Revenue Earned
                            </span>
                            <p className="text-2xl font-bold text-gray-900">
                                {loading ? "—" : `₦${totalEarnings.toLocaleString("en-NG")}`}
                            </p>
                            <span className="text-[11px] text-gray-500 font-medium">From completed bookings</span>
                        </div>
                        <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
                            <ArrowUpRight className="w-6 h-6" />
                        </div>
                    </CardContent>
                </Card>
            </div>

            <div className="flex items-center gap-4 mt-8 md:w-[400px]">
                <Button
                    variant="outline"
                    className="border border-[#FFDB58] text-gray-800 hover:bg-[#FFDB58]/10 flex-1 font-semibold"
                    onClick={() => navigate("withdraw-funds")}
                >
                    Withdraw Funds
                </Button>
                <Button
                    variant="ghost"
                    className="bg-[#FFDB58] hover:bg-[#FFDB58]/90 text-black flex-1 font-semibold"
                    onClick={() => navigate("topup-wallet")}
                >
                    Top Up
                </Button>
            </div>

            {/* Transactions Section */}
            <div className="mt-14">
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xl font-bold text-gray-900">Transaction History</h2>
                    <span className="text-xs text-gray-500">
                        {transactions.length} record{transactions.length === 1 ? "" : "s"}
                    </span>
                </div>

                {transactions.length === 0 && !loading ? (
                    <div className="p-10 border rounded-xl text-center bg-gray-50/50">
                        <Wallet className="w-10 h-10 text-gray-400 mx-auto mb-2" />
                        <p className="text-sm font-semibold text-gray-700">No transactions yet</p>
                        <p className="text-xs text-gray-500 mt-1">
                            Escrow payouts from completed and approved bookings will appear here automatically.
                        </p>
                    </div>
                ) : (
                    <div>
                        <DataTable
                            data={transactions}
                            columns={walletColumns}
                            searchPlaceholder="Search transactions..."
                            pageSize={10}
                            className="mb-8 w-full"
                        />
                    </div>
                )}
            </div>
        </div>
    );
}

export default WalletPage;