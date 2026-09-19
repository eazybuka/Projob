import type {HeaderProps} from "../../../interfaces/interfaces.ts";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem, DropdownMenuSeparator,
    DropdownMenuTrigger
} from "@/components/ui/dropdown-menu.tsx";
import {FaCog, FaGift, FaSignOutAlt, FaUniversity, FaUserCircle, FaWallet} from "react-icons/fa";
import {ChevronDown} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/auth-context.tsx";

function Header({ leftSide, rightSide, leftStyle , rightStyle , EnableProfile }: HeaderProps) {
    let navigate: ReturnType<typeof useNavigate>;
    try {
        navigate = useNavigate();
    } catch {
        navigate = (() => {}) as unknown as ReturnType<typeof useNavigate>;
    }
    const { user, signOut } = useAuth();

    const displayName = user?.displayName || user?.email?.split("@")[0] || "My Account";
    const email = user?.email || "";
    const photoURL = user?.photoURL || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=face";

    const handleSignOut = async () => {
        try {
            await signOut();
            navigate("/", { replace: true });
        } catch (err) {
            console.error("Logout error:", err);
        }
    };

    return (
        <div className={'flex lg:flex-row items-center justify-between w-full py-3 text-gray-800 text-lg flex-col gap-3'}>
            <div className={` ${leftStyle}`}>{leftSide}</div>
            <div className={`flex md:items-center justify-end gap-3 w-full ${rightStyle || ""}`}>
                {rightSide}
                {EnableProfile && (
                    <DropdownMenu>
                                    <DropdownMenuTrigger asChild className="cursor-pointer">
                                        <div className="hidden md:flex items-center gap-2 px-3 py-2 rounded-full bg-gradient-to-r from-amber-50 to-yellow-50 hover:from-amber-100 hover:to-yellow-100 border border-amber-200 hover:border-amber-300 transition-all duration-300 hover:shadow-md group">
                                            <div className="relative">
                                                <img
                                                    src={photoURL}
                                                    alt="Profile"
                                                    className="w-10 h-10 rounded-full object-cover ring-2 ring-amber-400 group-hover:ring-amber-500 transition-all duration-300"
                                                />
                                                <div className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 rounded-full border-2 border-white"></div>
                                            </div>

                                            <span className="text-sm font-semibold text-gray-800 hidden sm:inline max-w-[120px] truncate">
                                                {displayName}
                                            </span>

                                            <ChevronDown
                                                className="w-4 h-4 text-amber-600 group-hover:text-amber-700 transition-all duration-300 group-hover:translate-y-0.5"
                                            />
                                        </div>
                                    </DropdownMenuTrigger>

                                    <DropdownMenuContent
                                        align="end"
                                        className="w-64 p-2 bg-white border border-gray-200 shadow-xl rounded-xl animate-in fade-in slide-in-from-top-2 duration-200 z-50"
                                    >
                                        <div className="px-3 py-3 mb-2 bg-gradient-to-r from-amber-50 to-yellow-50 rounded-lg">
                                            <div className="flex items-center gap-3">
                                                <img
                                                    src={photoURL}
                                                    alt="Profile"
                                                    className="w-12 h-12 rounded-full object-cover ring-2 ring-amber-400"
                                                />
                                                <div className="overflow-hidden">
                                                    <p className="font-semibold text-gray-900 truncate">{displayName}</p>
                                                    <p className="text-xs text-gray-600 truncate">{email}</p>
                                                </div>
                                            </div>
                                        </div>

                                        <DropdownMenuItem
                                            onClick={() => navigate("/settings?tab=profile")}
                                            className="cursor-pointer rounded-lg hover:bg-amber-50 transition-colors duration-200 py-3"
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-lg bg-blue-100 flex items-center justify-center">
                                                    <FaUserCircle className="h-5 w-5 text-blue-600" />
                                                </div>
                                                <div>
                                                    <p className="font-medium text-gray-900">Profile</p>
                                                    <p className="text-xs text-gray-500">View and edit profile</p>
                                                </div>
                                            </div>
                                        </DropdownMenuItem>

                                        <DropdownMenuSeparator className="my-2" />

                                        <DropdownMenuItem
                                            onClick={() => navigate("/wallet")}
                                            className="cursor-pointer rounded-lg hover:bg-amber-50 transition-colors duration-200 py-3"
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-lg bg-green-100 flex items-center justify-center">
                                                    <FaWallet className="h-5 w-5 text-green-600" />
                                                </div>
                                                <div>
                                                    <p className="font-medium text-gray-900">Wallet</p>
                                                    <p className="text-xs text-gray-500">Manage balance & transactions</p>
                                                </div>
                                            </div>
                                        </DropdownMenuItem>

                                        <DropdownMenuSeparator className="my-2" />

                                        <DropdownMenuItem
                                            onClick={() => navigate("/settings?tab=banks")}
                                            className="cursor-pointer rounded-lg hover:bg-amber-50 transition-colors duration-200 py-3"
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-lg bg-purple-100 flex items-center justify-center">
                                                    <FaUniversity className="h-5 w-5 text-purple-600" />
                                                </div>
                                                <div>
                                                    <p className="font-medium text-gray-900">Banks</p>
                                                    <p className="text-xs text-gray-500">Connected accounts</p>
                                                </div>
                                            </div>
                                        </DropdownMenuItem>

                                        <DropdownMenuSeparator className="my-2" />

                                        <DropdownMenuItem
                                            onClick={() => navigate("/settings?tab=account")}
                                            className="cursor-pointer rounded-lg hover:bg-amber-50 transition-colors duration-200 py-3"
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center">
                                                    <FaCog className="h-5 w-5 text-gray-600" />
                                                </div>
                                                <div>
                                                    <p className="font-medium text-gray-900">Settings</p>
                                                    <p className="text-xs text-gray-500">Preferences & security</p>
                                                </div>
                                            </div>
                                        </DropdownMenuItem>

                                        <DropdownMenuSeparator className="my-2" />

                                        <DropdownMenuItem
                                            onClick={() => navigate("/settings?tab=refer")}
                                            className="cursor-pointer rounded-lg hover:bg-amber-50 transition-colors duration-200 py-3"
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-lg bg-amber-100 flex items-center justify-center">
                                                    <FaGift className="h-5 w-5 text-amber-600" />
                                                </div>
                                                <div>
                                                    <p className="font-medium text-gray-900">Refer and Earn</p>
                                                    <p className="text-xs text-gray-500">Invite friends & earn</p>
                                                </div>
                                            </div>
                                        </DropdownMenuItem>

                                        <DropdownMenuSeparator className="my-2" />

                                        <DropdownMenuItem
                                            onClick={handleSignOut}
                                            className="cursor-pointer rounded-lg hover:bg-red-50 transition-colors duration-200 py-3"
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-lg bg-red-100 flex items-center justify-center">
                                                    <FaSignOutAlt className="h-5 w-5 text-red-600" />
                                                </div>
                                                <div>
                                                    <p className="font-medium text-red-600">Logout</p>
                                                    <p className="text-xs text-gray-500">Sign out of account</p>
                                                </div>
                                            </div>
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
            </div>
        </div>
    )
}

export { Header };