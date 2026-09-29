import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/context/auth-context.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader";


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
