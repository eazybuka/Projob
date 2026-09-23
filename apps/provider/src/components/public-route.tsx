import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/context/auth-context.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";

/**
 * Route guard for guest-only pages (sign-in, sign-up, forgot-password).
 *
 * The mirror image of <ProtectedRoute />: if a Firebase user is already signed
 * in, there is no reason to show them the auth screens again, so they are sent
 * on to the app. If they were bounced here from a protected page, we honour the
 * `state.from` that <ProtectedRoute /> stored and return them to it; otherwise
 * they land on the dashboard.
 *
 * This also closes a small hole where a signed-in provider could re-run the
 * sign-up flow (re-triggering account/location setup) just by visiting /sign-up.
 *
 * A Firebase Auth session with no `users/{uid}` profile doc yet means signup
 * (phone OTP / Google) is still in progress — createUserCollections hasn't run
 * — so such a user is kept on the guest screens instead of being bounced away,
 * or they'd never reach the onboarding/permissions step or finish account
 * creation.
 *
 * NOTE: Like <ProtectedRoute />, this is a UX/navigation guard, not a security
 * boundary. Real authorization lives in Firestore Security Rules.
 */
function PublicRoute() {
    const { user, hasProfile, loading } = useAuth();
    const location = useLocation();

    if (loading) {
        return (
            <div className="flex h-screen justify-center items-center bg-[#FAFAFA]">
                <BrandLoader size="md" message="Just a moment..." />
            </div>
        );
    }

    if (user && hasProfile) {
        const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
        return <Navigate to={from || "/dashboard"} replace />;
    }

    return <Outlet />;
}

export default PublicRoute;
