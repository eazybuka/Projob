import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { Header } from "@/components/ui/header";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { PromoterApply, type Promoter } from "./promoter-apply";
import { PromoterDashboard } from "./promoter-dashboard";

// /promote (spec 0007 §4.1, build step 6): one page that follows the live
// promoters/{uid} doc. Approved promoters get their dashboard; everyone else
// sees the application form or the status of their application.

export default function PromotePage() {
    const { user } = useAuth();
    const [promoter, setPromoter] = useState<Promoter | null | undefined>(undefined);

    useEffect(() => {
        if (!user?.uid) return;
        return onSnapshot(
            doc(db, "promoters", user.uid),
            (snap) => setPromoter(snap.exists() ? (snap.data() as Promoter) : null),
            (err) => {
                console.error("Error loading promoter profile:", err);
                setPromoter(null);
            }
        );
    }, [user?.uid]);

    return (
        <div className="w-full flex flex-col gap-6 pb-20 px-2.5 sm:px-4 md:px-6">
            <Header
                leftSide={
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900">{promoter?.status === "active" ? "Promoter Dashboard" : "Become a Promoter"}</h1>
                        <p className="text-sm text-gray-500">Share providers&apos; products with your own code and earn a commission on every delivered order.</p>
                    </div>
                }
                EnableProfile
            />
            {promoter === undefined && <BrandLoader size="md" message="Loading..." />}
            {promoter !== undefined && (promoter?.status === "active" && user?.uid ?
                <PromoterDashboard uid={user.uid} promoter={promoter} /> :
                <PromoterApply promoter={promoter} />)}
        </div>
    );
}
