import { Outlet } from "react-router-dom";
import { BrandLogo } from "../components/common/BrandLogo";
import { ShieldCheck } from "lucide-react";

const AuthLayout = () => {
    return (
        <div className="min-h-screen w-full bg-[#000B46] text-white flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden">
            {/* Background Glows */}
            <div className="absolute top-0 -left-40 w-96 h-96 bg-blue-600/20 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute bottom-0 -right-40 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

            <div className="w-full max-w-md relative z-10 space-y-6">
                {/* Header Brand */}
                <div className="text-center space-y-2">
                    <div className="flex justify-center mb-1">
                        <BrandLogo variant="admin" size="lg" light={true} />
                    </div>
                    <p className="text-xs text-gray-400 max-w-xs mx-auto">
                        Secure administrative workspace & infrastructure control center
                    </p>
                </div>

                {/* Form Section */}
                <Outlet />

                {/* Footer Security Badge */}
                <div className="text-center text-[11px] text-gray-400 flex items-center justify-center gap-1.5 pt-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-400 inline" />
                    <span>Protected by 256-bit encryption & Role-Based Access Control</span>
                </div>
            </div>
        </div>
    );
};

export default AuthLayout;
