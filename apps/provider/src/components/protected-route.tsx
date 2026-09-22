import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/context/auth-context.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";

/**
 * Route guard for authenticated-only areas of the provider app.
 *
 * Used as a layout route: any child routes render through <Outlet /> only when
 * a Firebase user is present. Unauthenticated visitors are redirected to the
 * sign-in page ("/"), and the location they tried to reach is preserved in
 * `state.from` so we can send them back there after a successful sign-in.
 *
 * NOTE: This is a UX/navigation guard, not a security boundary. The real
 * authorization must live in Firestore Security Rules — a determined user can
 * always bypass client-side routing. This simply keeps unauthenticated users
 * out of the app shell.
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
        return <Navigate to="/" replace state={{ from: location }} />;
    }

    return <Outlet />;
}

export default ProtectedRoute;
