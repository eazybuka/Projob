import { Navigate } from "react-router-dom";

import Cookies from "js-cookie"
import { useEffect, useState } from "react";
import Loader from "../components/common/Loader";

const ProtectedRoute = ({ children }) => {

    // const navigate = useNavigate()
    const [isLoading, setIsLoading] = useState(true);
    const [isAuthenticated, setIsAuthenticated] = useState(false);

    useEffect(() => {
        const token = Cookies.get("userToken");
        if (token) {
            setIsAuthenticated(true); // Token exists, grant access
        } else {
            setIsAuthenticated(false); // Redirect to login if no token
        }
        setIsLoading(false); // Stop the loader
    }, []);




    if (isLoading) {
        return (
            <div className="fixed top-0 bottom-0 left-0 right-0 w-full h-full bg-white z-50 flex_center">
                <Loader size="30px" />
            </div>
        );
    }
    return isAuthenticated ? (
        <>{children}</>
    ) : (
        <Navigate to="/auth/login" />
    );
};

export default ProtectedRoute;
