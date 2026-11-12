import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/context/auth-context";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { returnStateFor, SIGN_IN_PATH } from "@/lib/return-to";

/**
 * Route guard for authenticated-only areas of the app (checkout, orders,
 * wallet, messages, settings…). Browsing pages are open to guests instead.
 *
 * Used as a layout route: any child routes render through <Outlet /> only when
 * a Firebase user is present. Unauthenticated visitors are redirected to the
 * sign-in page, and the location they tried to reach (query string included)
 * is preserved in `state.from` so we can send them back there after signing in.
 *
 * NOTE: This is a UX/navigation guard, not a security boundary. The real
 * authorization must live in Firestore Security Rules — a determined user can
 * always bypass client-side routing.
 */
function ProtectedRoute() {
    const { user, loading } = useAuth();
    const location = useLocation();

    // Defensive: AuthProvider already withholds children until auth resolves,
    // but guard the loading state here too in case that changes.
    if (loading) {
        return (
            <div className="flex h-screen justify-center items-center bg-[#FAFAFA]">
                <BrandLoader size="md" message="Verifying session..." />
            </div>
        );
    }

    if (!user) {
        return <Navigate to={SIGN_IN_PATH} replace state={returnStateFor(location)} />;
    }

    return <Outlet />;
}

export default ProtectedRoute;
