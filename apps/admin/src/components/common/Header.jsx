import { HiMenuAlt3, HiX } from "react-icons/hi";
import { useAuthContext } from "../../context/ContextExport";
import { Shield, Landmark, Bell } from "lucide-react";
import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { BrandLogo } from "./BrandLogo";

export function Header({ toggleSidebar, isOpen }) {
    const { user } = useAuthContext();
    const [currentTime, setCurrentTime] = useState(new Date());

    useEffect(() => {
        const timer = setInterval(() => setCurrentTime(new Date()), 60000);
        return () => clearInterval(timer);
    }, []);

    const userInitial = (user?.displayName || user?.email || "A").charAt(0).toUpperCase();
    const formattedDate = currentTime.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
    });

    return (
        <header className="h-[64px] fixed z-40 top-0 lg:left-64 left-0 right-0 bg-white/90 backdrop-blur-md border-b border-gray-200/80 px-4 sm:px-6 flex items-center justify-between transition-all">
            {/* Left: Mobile Toggle & Page Context */}
            <div className="flex items-center gap-3">
                <button
                    onClick={toggleSidebar}
                    aria-label="Toggle Navigation"
                    className="p-2 text-gray-700 hover:text-gray-950 hover:bg-gray-100 rounded-lg lg:hidden transition-colors"
                >
                    {isOpen ? <HiX className="text-2xl" /> : <HiMenuAlt3 className="text-2xl" />}
                </button>

                {/* Mobile Brand Logo */}
                <div className="lg:hidden flex items-center">
                    <BrandLogo variant="admin" size="sm" />
                </div>

                <div className="hidden sm:flex items-center gap-2">
                    <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        Live Operations
                    </span>
                    <span className="text-xs text-gray-400 font-medium">|</span>
                    <span className="text-xs text-gray-500 font-medium hidden md:inline">
                        {formattedDate}
                    </span>
                </div>
            </div>

            {/* Right: Quick Actions & Profile */}
            <div className="flex items-center gap-3">
                {/* Fast shortcut to Treasury */}
                <Link
                    to="/treasury"
                    className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-primary_b bg-light_b/60 hover:bg-light_b rounded-lg border border-primary_b/10 transition-colors"
                >
                    <Landmark className="w-3.5 h-3.5 text-primary_b" />
                    <span>Treasury Hub</span>
                </Link>

                {/* Verification Queue shortcut */}
                <Link
                    to="/verify"
                    className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:text-gray-950 hover:bg-gray-100 rounded-lg transition-colors"
                >
                    <Shield className="w-3.5 h-3.5 text-blue-600" />
                    <span>Verifications</span>
                </Link>

                <div className="h-5 w-[1px] bg-gray-200 hidden sm:block" />

                {/* Admin User Chip */}
                <div className="flex items-center gap-2.5 pl-1">
                    <div className="w-8 h-8 rounded-full bg-primary_b text-white font-bold text-xs flex items-center justify-center shadow-sm ring-2 ring-primary_b/10">
                        {userInitial}
                    </div>
                    <div className="hidden sm:flex flex-col text-left">
                        <span className="text-xs font-semibold text-gray-900 leading-tight max-w-[140px] truncate">
                            {user?.displayName || user?.email?.split("@")[0] || "Administrator"}
                        </span>
                        <span className="text-[10px] text-gray-400 font-medium tracking-tight">
                            Super Admin
                        </span>
                    </div>
                </div>
            </div>
        </header>
    );
}