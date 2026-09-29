import { useState } from "react";

import { Link, Outlet, useLocation } from "react-router-dom";
import { Header } from "./Header";
import { useAuthContext } from "../../context/ContextExport";

export default function Sidebar() {
    const { logOut } = useAuthContext()
    const [isOpen, setIsOpen] = useState(false);
    const { pathname } = useLocation();
    // console.log("location", location);
    const toggleSidebar = () => {
        setIsOpen(!isOpen);
    };

    const sideBarData = [
        {
            id: 1,
            label: "Dashboard",
            url: "",
        },
        {
            id: 2,
            label: "Users",
            url: "users",
        },
        {
            id: 3,
            label: "Verification",
            url: "verify",
        },
        {
            id: 4,
            label: "Services",
            url: "services",
        },
        {
            id: 5,
            label: "Wallet",
            url: "wallets",
        },
        {
            id: 6,
            label: "Events",
            url: "events",
        },
        {
            id: 7,
            label: "Orders",
            url: "orders",
        },
        {
            id: 8,
            label: "Courses",
            url: "courses",
        },
        {
            id: 9,
            label: "Field Experts",
            url: "field-experts",
        }
    ];

    return (
        <div className="flex h-screen">
            {/* Sidebar for large screens */}
            <div className="hidden lg:block w-64 bg-primary_b text-white fixed top-0 left-0 bottom-0 ">
                <div className="p-4 text-xl font-bold border-b border-gray-700">
                    ProJob Admin
                </div>
                <ul className="mt-4 flex flex-col">
                    {sideBarData?.map(({ id, url, label }) => {
                        return (
                            <Link
                                key={id}
                                to={`/${url}`}
                                className={`p-4 hover:bg-gray-700 ${pathname.includes(url)
                                    ? "bg-primary_b_100"
                                    : ""
                                    } `}
                            >
                                {label}
                            </Link>
                        );
                    })}
                </ul>
                <div>
                    <button
                        className={`p-4  bg-red-600 w-full text-left `}
                        onClick={logOut}
                    >
                        Log out
                    </button>
                </div>
            </div>

            {/* Drawer for mobile */}
            <div className="lg:hidden absolute">
                {/* Overlay */}
                <div
                    className={`fixed inset-0 bg-black bg-opacity-50 z-40 transition-opacity ${isOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                        }`}
                    onClick={toggleSidebar}
                ></div>

                {/* Drawer */}
                <div
                    className={`fixed left-0 top-0 w-64 h-full bg-gray-800 text-white z-50 transform transition-transform ${isOpen ? "translate-x-0" : "-translate-x-full"
                        }`}
                >
                    <div className="p-4 text-xl font-bold border-b border-gray-700">
                        ProJob Admin
                    </div>
                    <ul className="mt-4 flex flex-col">
                        {sideBarData?.map(({ id, url, label }) => {
                            return (
                                <Link
                                    key={id}
                                    to={url}
                                    className={`p-4 hover:bg-gray-700 ${pathname === url ? "bg-primary_b" : ""
                                        } `}
                                >
                                    {label}
                                </Link>
                            );
                        })}
                    </ul>
                    <div>
                        <button
                            className={`p-4  bg-red-600 w-full text-left `}
                            onClick={logOut}
                        >
                            Log out
                        </button>
                    </div>
                </div>
            </div>

            {/* Main Content */}
            <div className="px-4 w-full lg:ml-64">
                {/* header section */}
                <Header isOpen={isOpen} toggleSidebar={toggleSidebar} />
                {/* content section */}
                <div className="mt-20">
                    <Outlet />
                </div>
            </div>
        </div>
    );


}
