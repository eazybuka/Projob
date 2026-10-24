import React, { useState, useEffect } from "react";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { Header } from "@/components/ui/header";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select";
import { useNavigate } from "react-router-dom";
import { auth, db, functions } from "@/config/firebase";
import { doc, collection, onSnapshot, addDoc, serverTimestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { z } from "zod";
import { WITHDRAWAL_MIN, fieldErrors, nairaAmount, nubanAccountNumber } from "@/lib/validation";
import { toast } from "sonner";
import {
    Wallet,
    Building2,
    CheckCircle2,
    Plus
} from "lucide-react";
import { MiniSpinner } from "@/components/ui/mini-spinner";

interface BankItem {
    name: string;
    code: string;
    slug: string;
    id: number;
}

interface SavedBankAccount {
    id: string;
    bankName: string;
    bankCode: string;
    accountNumber: string;
    accountName: string;
}

const FALLBACK_BANKS: BankItem[] = [
    { name: "Access Bank", code: "044", slug: "access-bank", id: 1 },
    { name: "First Bank of Nigeria", code: "011", slug: "first-bank-of-nigeria", id: 2 },
    { name: "Guaranty Trust Bank (GTB)", code: "058", slug: "guaranty-trust-bank", id: 3 },
    { name: "Zenith Bank", code: "057", slug: "zenith-bank", id: 4 },
    { name: "United Bank for Africa (UBA)", code: "033", slug: "united-bank-for-africa", id: 5 },
    { name: "Kuda Bank", code: "50211", slug: "kuda-bank", id: 6 },
    { name: "OPay", code: "999992", slug: "opay", id: 7 },
    { name: "PalmPay", code: "999991", slug: "palmpay", id: 8 },
    { name: "Moniepoint MFB", code: "50515", slug: "moniepoint-mfb", id: 9 },
    { name: "Fidelity Bank", code: "070", slug: "fidelity-bank", id: 10 },
    { name: "Stanbic IBTC Bank", code: "221", slug: "stanbic-ibtc-bank", id: 11 },
    { name: "Sterling Bank", code: "232", slug: "sterling-bank", id: 12 },
    { name: "Union Bank of Nigeria", code: "032", slug: "union-bank-of-nigeria", id: 13 },
    { name: "Wema Bank", code: "035", slug: "wema-bank", id: 14 },
    { name: "FCMB", code: "214", slug: "first-city-monument-bank", id: 15 },
    { name: "Polaris Bank", code: "076", slug: "polaris-bank", id: 16 },
    { name: "Ecobank Nigeria", code: "050", slug: "ecobank-nigeria", id: 17 },
    { name: "Keystone Bank", code: "082", slug: "keystone-bank", id: 18 },
    { name: "Jaiz Bank", code: "301", slug: "jaiz-bank", id: 19 },
    { name: "Taj Bank", code: "302", slug: "taj-bank", id: 20 },
];


/**
 * The withdrawal form. The amount is capped at the available balance; a new
 * bank account must be chosen, 10 digits and verified (name resolved).
 */
function makeWithdrawSchema(balance: number) {
    return z
        .object({
            amount: nairaAmount({
                min: WITHDRAWAL_MIN,
                max: Math.max(0, balance),
                maxMessage: `Insufficient balance. Available: ₦${balance.toLocaleString("en-NG")}`,
            }),
            accountChoice: z.string(),
            bankCode: z.string(),
            accountNumber: z.string(),
            accountName: z.string(),
        })
        .superRefine((v, ctx) => {
            if (v.accountChoice !== "new") return;
            if (!v.bankCode) ctx.addIssue({ code: "custom", path: ["bankCode"], message: "Choose your bank" });
            const nuban = nubanAccountNumber.safeParse(v.accountNumber);
            if (!nuban.success) {
                ctx.addIssue({ code: "custom", path: ["accountNumber"], message: nuban.error.issues[0].message });
            } else if (!v.accountName) {
                ctx.addIssue({ code: "custom", path: ["accountNumber"], message: "Tap Verify Name to confirm the account" });
            }
        });
}

function WithdrawFundsPage() {
    const navigate = useNavigate();
    const providerId = auth.currentUser?.uid;

    const [balance, setBalance] = useState<number>(0);
    const [pendingBalance, setPendingBalance] = useState<number>(0);
    const [loadingWallet, setLoadingWallet] = useState<boolean>(true);

    // Bank list
    const [banks, setBanks] = useState<BankItem[]>(FALLBACK_BANKS);
    const [loadingBanks, setLoadingBanks] = useState<boolean>(false);

    // Saved Bank Accounts
    const [savedAccounts, setSavedAccounts] = useState<SavedBankAccount[]>([]);
    const [selectedAccountId, setSelectedAccountId] = useState<string>("new");

    // Form states for new bank
    const [selectedBankCode, setSelectedBankCode] = useState<string>("");
    const [accountNumber, setAccountNumber] = useState<string>("");
    const [resolvedAccountName, setResolvedAccountName] = useState<string>("");
    const [isResolving, setIsResolving] = useState<boolean>(false);
    const [saveAccountCheckbox, setSaveAccountCheckbox] = useState<boolean>(true);

    // Amount state
    const [amount, setAmount] = useState<string>("");
    const [submitting, setSubmitting] = useState<boolean>(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const formValues = {
        amount,
        accountChoice: selectedAccountId,
        bankCode: selectedBankCode,
        accountNumber,
        accountName: resolvedAccountName,
    };
    const formValid = makeWithdrawSchema(balance).safeParse(formValues).success;

    // 1. Listen to provider wallet
    useEffect(() => {
        if (!providerId) {
            setLoadingWallet(false);
            return;
        }

        const walletRef = doc(db, "wallets", providerId);
        const unsubWallet = onSnapshot(walletRef, (snap) => {
            if (snap.exists()) {
                const data = snap.data();
                setBalance(Number(data.balance) || 0);
                setPendingBalance(Number(data.pendingBalance) || 0);
            } else {
                setBalance(0);
                setPendingBalance(0);
            }
            setLoadingWallet(false);
        }, (err) => {
            console.warn("Wallet snapshot notice:", err);
            setLoadingWallet(false);
        });

        // Listen to saved bank accounts
        const bankAccountsRef = collection(db, "wallets", providerId, "bankAccounts");
        const unsubBanks = onSnapshot(bankAccountsRef, (snap) => {
            const list: SavedBankAccount[] = snap.docs.map((d) => ({
                id: d.id,
                ...d.data(),
            })) as SavedBankAccount[];
            setSavedAccounts(list);
            if (list.length > 0 && selectedAccountId === "new") {
                setSelectedAccountId(list[0].id);
            }
        }, (err) => {
            console.warn("Bank accounts snapshot notice:", err);
            setSavedAccounts([]);
        });

        return () => {
            unsubWallet();
            unsubBanks();
        };
    }, [providerId]);

    // 2. Fetch Nigerian Banks list via Cloud Function
    useEffect(() => {
        const fetchBanks = async () => {
            try {
                const getBanksFn = httpsCallable<void, { success: boolean; banks: BankItem[] }>(
                    functions,
                    "getNigerianBanks"
                );
                const res = await getBanksFn();
                if (res.data?.banks && res.data.banks.length > 0) {
                    setBanks(res.data.banks);
                }
            } catch (err) {
                console.warn("Remote bank fetch unavailable, using built-in list:", err);
                setBanks(FALLBACK_BANKS);
            } finally {
                setLoadingBanks(false);
            }
        };

        fetchBanks();
    }, []);

    // 3. Resolve Account Name when 10 digits and bank selected
    const handleResolveAccount = async () => {
        if (!selectedBankCode || !nubanAccountNumber.safeParse(accountNumber).success) {
            toast.error("Please select a bank and enter a valid 10-digit account number");
            return;
        }

        setIsResolving(true);
        setResolvedAccountName("");

        try {
            const resolveFn = httpsCallable<
                { accountNumber: string; bankCode: string },
                { success: boolean; accountName: string; accountNumber: string }
            >(functions, "resolveBankAccount");

            const res = await resolveFn({
                accountNumber,
                bankCode: selectedBankCode,
            });

            if (res.data?.success && res.data.accountName) {
                setResolvedAccountName(res.data.accountName);
                toast.success(`Account verified: ${res.data.accountName}`);
            } else {
                toast.error("Could not verify account name. Please check details.");
            }
        } catch (error: any) {
            console.error("Resolution error:", error);
            toast.error(error.message || "Failed to resolve bank account");
        } finally {
            setIsResolving(false);
        }
    };

    const handleQuickPercent = (pct: number) => {
        if (balance <= 0) return;
        const val = Math.floor((balance * pct) / 100);
        setAmount(String(val));
    };

    const handleSubmitWithdrawal = async (e: React.FormEvent) => {
        e.preventDefault();
        const parsed = makeWithdrawSchema(balance).safeParse(formValues);
        if (!parsed.success) {
            setErrors(fieldErrors(parsed.error));
            toast.error(parsed.error.issues[0]?.message || "Please check the form");
            return;
        }
        setErrors({});
        const numAmount = parsed.data.amount;

        let targetBankDetails = {
            bankName: "",
            bankCode: "",
            accountNumber: "",
            accountName: "",
        };

        if (selectedAccountId !== "new") {
            const saved = savedAccounts.find((a) => a.id === selectedAccountId);
            if (!saved) {
                toast.error("Selected bank account not found");
                return;
            }
            targetBankDetails = {
                bankName: saved.bankName,
                bankCode: saved.bankCode,
                accountNumber: saved.accountNumber,
                accountName: saved.accountName,
            };
        } else {
            const foundBank = banks.find((b) => b.code === selectedBankCode);
            targetBankDetails = {
                bankName: foundBank ? foundBank.name : "Nigerian Bank",
                bankCode: selectedBankCode,
                accountNumber,
                accountName: resolvedAccountName,
            };
        }
        // Saved only once the withdrawal is accepted, and never twice.
        const shouldSaveAccount = selectedAccountId === "new" && saveAccountCheckbox && !!providerId &&
            !savedAccounts.some((a) => a.accountNumber === targetBankDetails.accountNumber && a.bankCode === targetBankDetails.bankCode);

        setSubmitting(true);
        try {
            const requestWithdrawalFn = httpsCallable<
                { amount: number; bankDetails: typeof targetBankDetails },
                { success: boolean; message: string }
            >(functions, "requestWithdrawal");

            const res = await requestWithdrawalFn({
                amount: numAmount,
                bankDetails: targetBankDetails,
            });

            if (res.data?.success) {
                if (shouldSaveAccount && providerId) {
                    try {
                        await addDoc(collection(db, "wallets", providerId, "bankAccounts"), {
                            ...targetBankDetails,
                            createdAt: serverTimestamp(),
                        });
                    } catch (saveErr) {
                        console.error("Error saving bank account:", saveErr);
                    }
                }
                toast.success("Withdrawal request submitted successfully!");
                navigate("/wallet");
            } else {
                throw new Error(res.data?.message || "Withdrawal request failed");
            }
        } catch (error: any) {
            console.error("Withdrawal submission error:", error);
            toast.error(error.message || "Failed to submit withdrawal request");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="max-w-2xl pb-16 px-2.5 sm:px-4 md:px-6">
            {/* Breadcrumbs */}
            <div className="pb-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/wallet">Wallet</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Withdraw Funds</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title="Withdraw Funds" />
            <p className="text-sm text-gray-500 -mt-3 mb-6">
                Transfer your earnings directly to your verified Nigerian commercial or fintech bank account.
            </p>

            {/* Balance Overview Card */}
            <Card className="mb-6 bg-gradient-to-br from-amber-50 to-yellow-50 border border-amber-200 shadow-sm rounded-xl">
                <CardContent className="p-5 flex items-center justify-between">
                    <div>
                        <span className="text-xs text-amber-900 font-semibold flex items-center gap-1.5 uppercase tracking-wider">
                            <Wallet className="w-3.5 h-3.5 text-amber-600" />
                            Available for Withdrawal
                        </span>
                        <h2 className="text-2xl font-extrabold text-gray-950 mt-1">
                            {loadingWallet ? "—" : `₦${balance.toLocaleString("en-NG")}`}
                        </h2>
                        <span className="text-[11px] text-gray-500">
                            Minimum withdrawal threshold: ₦1,000
                        </span>
                    </div>

                    {pendingBalance > 0 && (
                        <div className="text-right">
                            <span className="text-xs text-gray-500 font-medium block">Pending Payout</span>
                            <span className="text-sm font-bold text-amber-700">
                                ₦{pendingBalance.toLocaleString("en-NG")}
                            </span>
                        </div>
                    )}
                </CardContent>
            </Card>

            <form onSubmit={handleSubmitWithdrawal} className="space-y-5">
                {/* Bank Account Selection */}
                <div>
                    <Label className="text-sm font-bold text-gray-900 block mb-2">Withdraw To</Label>

                    {savedAccounts.length > 0 && (
                        <div className="space-y-2 mb-3">
                            {savedAccounts.map((acc) => (
                                <div
                                    key={acc.id}
                                    onClick={() => setSelectedAccountId(acc.id)}
                                    className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                                        selectedAccountId === acc.id
                                            ? "border-amber-500 bg-amber-50/50 shadow-sm"
                                            : "border-gray-200 hover:border-gray-300 bg-white"
                                    }`}
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center text-gray-600">
                                            <Building2 className="w-4 h-4" />
                                        </div>
                                        <div>
                                            <p className="font-bold text-xs text-gray-900">{acc.accountName}</p>
                                            <p className="text-[11px] text-gray-500">
                                                {acc.bankName} • {acc.accountNumber}
                                            </p>
                                        </div>
                                    </div>
                                    <div
                                        className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                            selectedAccountId === acc.id
                                                ? "border-amber-500 bg-amber-500 text-white"
                                                : "border-gray-300"
                                        }`}
                                    >
                                        {selectedAccountId === acc.id && (
                                            <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                        )}
                                    </div>
                                </div>
                            ))}

                            <div
                                onClick={() => setSelectedAccountId("new")}
                                className={`p-3 rounded-xl border-2 border-dashed cursor-pointer transition-all flex items-center justify-center gap-2 text-xs font-semibold ${
                                    selectedAccountId === "new"
                                        ? "border-amber-500 bg-amber-50/30 text-amber-900"
                                        : "border-gray-300 text-gray-600 hover:border-gray-400"
                                }`}
                            >
                                <Plus className="w-4 h-4" />
                                Use a different bank account
                            </div>
                        </div>
                    )}

                    {/* New Bank Form */}
                    {selectedAccountId === "new" && (
                        <div className="p-4 border rounded-xl bg-gray-50/70 space-y-3">
                            <div>
                                <Label className="text-xs font-semibold text-gray-700 block mb-1.5">
                                    Select Destination Bank
                                </Label>
                                <Select value={selectedBankCode} onValueChange={setSelectedBankCode}>
                                    <SelectTrigger className="w-full bg-white">
                                        <SelectValue
                                            placeholder={loadingBanks ? "Loading banks..." : "Choose Nigerian Bank"}
                                        />
                                    </SelectTrigger>
                                    <SelectContent className="max-h-60">
                                        <SelectGroup>
                                            {banks.map((b) => (
                                                <SelectItem key={b.code} value={b.code}>
                                                    {b.name}
                                                </SelectItem>
                                            ))}
                                        </SelectGroup>
                                    </SelectContent>
                                </Select>
                                {errors.bankCode && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.bankCode}</p>}
                            </div>

                            <div>
                                <Label className="text-xs font-semibold text-gray-700 block mb-1.5">
                                    10-Digit NUBAN Account Number
                                </Label>
                                <div className="flex gap-2">
                                    <Input
                                        type="text"
                                        maxLength={10}
                                        value={accountNumber}
                                        onChange={(e) => {
                                            const val = e.target.value.replace(/\D/g, "");
                                            setAccountNumber(val);
                                            setResolvedAccountName("");
                                        }}
                                        placeholder="0123456789"
                                        className="bg-white font-mono"
                                    />
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={handleResolveAccount}
                                        disabled={
                                            isResolving ||
                                            !selectedBankCode ||
                                            !nubanAccountNumber.safeParse(accountNumber).success
                                        }
                                        className="shrink-0 text-xs font-semibold border-amber-300 text-amber-800 hover:bg-amber-100"
                                    >
                                        {isResolving ? (
                                            <MiniSpinner size="sm" />
                                        ) : (
                                            "Verify Name"
                                        )}
                                    </Button>
                                </div>
                                {errors.accountNumber && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.accountNumber}</p>}
                            </div>

                            {/* Verified Account Name Badge */}
                            {resolvedAccountName && (
                                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2.5 text-xs text-emerald-900 font-medium">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                    <span>
                                        Account Name: <strong>{resolvedAccountName}</strong>
                                    </span>
                                </div>
                            )}

                            {/* Security Disclaimer */}
                            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
                                <p className="font-semibold mb-1">🔒 Security Requirement</p>
                                <p>
                                    The bank account name must match your registered name. This protects your account from unauthorized withdrawals. If the name doesn't match, the withdrawal will be rejected.
                                </p>
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                                <input
                                    type="checkbox"
                                    id="saveBank"
                                    checked={saveAccountCheckbox}
                                    onChange={(e) => setSaveAccountCheckbox(e.target.checked)}
                                    className="rounded border-gray-300 text-amber-500 focus:ring-amber-400"
                                />
                                <label htmlFor="saveBank" className="text-xs text-gray-600 cursor-pointer">
                                    Save this bank account for fast withdrawals in future
                                </label>
                            </div>
                        </div>
                    )}
                </div>

                {/* Amount Section */}
                <div>
                    <div className="flex items-center justify-between mb-1.5">
                        <Label className="text-sm font-bold text-gray-900">Withdrawal Amount (₦)</Label>
                        <span className="text-xs text-gray-500">
                            Available: ₦{balance.toLocaleString("en-NG")}
                        </span>
                    </div>

                    <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-gray-400">₦</span>
                        <Input
                            type="number"
                            min="1000"
                            max={balance}
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            placeholder="e.g. 25000"
                            className="pl-8 font-bold text-lg bg-white"
                        />
                    </div>
                    {errors.amount && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.amount}</p>}

                    {/* Quick Percentage Chips */}
                    <div className="flex items-center gap-2 mt-2">
                        {[25, 50, 75, 100].map((pct) => (
                            <button
                                key={pct}
                                type="button"
                                onClick={() => handleQuickPercent(pct)}
                                className="px-2.5 py-1 text-xs font-semibold bg-gray-100 hover:bg-amber-100 text-gray-700 hover:text-amber-900 rounded-md transition-colors"
                            >
                                {pct === 100 ? "Max" : `${pct}%`}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Summary Box */}
                {Number(amount) > 0 && (
                    <Card className="border bg-gray-50/80 rounded-xl">
                        <CardContent className="p-4 space-y-2 text-xs">
                            <div className="flex justify-between text-gray-600">
                                <span>Requested Amount</span>
                                <span className="font-semibold text-gray-900">
                                    ₦{Number(amount).toLocaleString("en-NG")}
                                </span>
                            </div>
                            <div className="flex justify-between text-gray-600">
                                <span>Platform Processing Fee</span>
                                <span className="font-semibold text-emerald-600">Free (₦0)</span>
                            </div>
                            <div className="border-t pt-2 flex justify-between font-bold text-sm text-gray-900">
                                <span>Net Payout to Bank</span>
                                <span className="text-amber-600">
                                    ₦{Number(amount).toLocaleString("en-NG")}
                                </span>
                            </div>
                        </CardContent>
                    </Card>
                )}

                <Button
                    type="submit"
                    disabled={submitting || !formValid}
                    className="w-full bg-[#FFDB58] hover:bg-[#E6C34F] text-gray-950 font-bold h-12 shadow-md transition-all"
                >
                    {submitting ? (
                        <>
                            <MiniSpinner size="sm" className="mr-2" />
                            Submitting Withdrawal...
                        </>
                    ) : (
                        `Confirm Withdrawal of ₦${Number(amount || 0).toLocaleString("en-NG")}`
                    )}
                </Button>
            </form>
        </div>
    );
}

export default WithdrawFundsPage;