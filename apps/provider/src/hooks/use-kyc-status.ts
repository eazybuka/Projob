import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { kycState, type KycState } from "@easybuka/shared";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";

/**
 * Live identity (KYC) status of the signed-in provider, from users/{uid}.
 * `verified` is the marketplace Verified-seller flag that an approved KYC sets.
 */
export function useKycStatus() {
    const { user } = useAuth();
    const [state, setState] = useState<{
        kyc: KycState;
        verified: boolean;
        rejectionNotes: string | null;
        phoneNumber: string | null;
        loading: boolean;
    }>({ kyc: "none", verified: false, rejectionNotes: null, phoneNumber: null, loading: true });

    useEffect(() => {
        if (!user?.uid) {
            setState((s) => ({ ...s, loading: false }));
            return;
        }
        const unsub = onSnapshot(
            doc(db, "users", user.uid),
            (snap) => {
                const data = snap.data() || {};
                setState({
                    kyc: kycState(data),
                    verified: data.verified === true,
                    rejectionNotes: data.kycRejectionNotes || null,
                    phoneNumber: data.phoneVerified ? data.phoneNumber || null : null,
                    loading: false,
                });
            },
            (err) => {
                console.error("Error listening to KYC status:", err);
                setState((s) => ({ ...s, loading: false }));
            }
        );
        return () => unsub();
    }, [user?.uid]);

    return state;
}
