import { useNavigate } from "react-router-dom";
import { BadgeCheck, Clock, ShieldAlert } from "lucide-react";
import type { KycState } from "@easybuka/shared";
import { Button } from "@/components/ui/button";

/**
 * Marketplace seller verification. Products show the "Verified" badge only
 * when users.verified is set, which an approved identity (KYC) check grants
 * (onVerificationReviewed → syncSellerVerification updates every listing).
 */
export function SellerVerificationBanner({
    kyc,
    verified,
    loading,
}: {
    kyc: KycState;
    verified: boolean;
    loading: boolean;
}) {
    const navigate = useNavigate();
    if (loading) return null;

    if (verified) {
        return (
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                <BadgeCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Verified seller: your products show the Verified badge.</span>
            </div>
        );
    }

    if (kyc === "pending") {
        return (
            <div className="flex items-start gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
                <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>Your identity check is under review. Your products get the Verified badge as soon as it's approved.</span>
            </div>
        );
    }

    return (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-300/80 bg-amber-50/70 p-4">
            <div className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                    <p className="text-sm font-bold text-gray-950">
                        {kyc === "rejected" ? "Your identity check needs attention" : "Become a Verified seller"}
                    </p>
                    <p className="text-xs text-gray-600">
                        Buyers trust the Verified badge. Verify your identity once and it appears on all your products.
                    </p>
                </div>
            </div>
            <Button
                onClick={() => navigate(`/dashboard/verify?next=${encodeURIComponent("/marketplace/products")}`)}
                className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold text-xs rounded-xl shrink-0"
            >
                Verify my identity
            </Button>
        </div>
    );
}
