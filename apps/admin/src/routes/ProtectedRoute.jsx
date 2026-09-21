import { Navigate } from "react-router-dom";

import { useAuthContext } from "../context/ContextExport";
import Loader from "../components/common/Loader";

const ProtectedRoute = ({ children }) => {
    const { user, loading } = useAuthContext();

    if (loading) {
        return (
            <div className="fixed top-0 bottom-0 left-0 right-0 w-full h-full bg-white z-50 flex_center">
                <Loader size="30px" />
            </div>
        );
    }

    return user ? <>{children}</> : <Navigate to="/auth/login" />;
};

export default ProtectedRoute;
