import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "@/config/firebase";

// BUG-071: payouts go only to bank accounts in the person's payout name: the name their bank
// confirmed on their first withdrawal (or, for a provider, their verified ID name). Tells them
// which name that is, or how it gets set.
export function PayoutNameNote({ className = "" }: { className?: string }) {
    const [name, setName] = useState<string | null | undefined>(undefined);
    useEffect(() => {
        const uid = auth.currentUser?.uid;
        if (!uid) return;
        getDoc(doc(db, "users", uid))
            .then((snap) => {
                const d = snap.data() || {};
                const kycName = d.kycStatus === "approved" ? `${d.firstName || ""} ${d.lastName || ""}`.trim() : "";
                setName(String(d.payoutName || "") || kycName || null);
            })
            .catch(() => setName(null));
    }, []);
    if (name === undefined) return null;
    return (
        <div className={`rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 ${className}`}>
            <p className="font-semibold mb-1">Payout name</p>
            {name ? (
                <p>
                    Payouts go only to bank accounts in your payout name, <strong>{name}</strong>. To change it, contact support.
                </p>
            ) : (
                <p>
                    Your first withdrawal sets your payout name: the name on that bank account, as your bank confirms it. After that,
                    payouts only go to accounts in that name. This keeps your money safe if someone else gets into your account.
                </p>
            )}
        </div>
    );
}
