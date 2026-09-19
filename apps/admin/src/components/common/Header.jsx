import { HiMenuAlt3, HiX } from "react-icons/hi";

export function Header({ toggleSidebar, isOpen }) {
    return <div className="max-h-[60px] h-full fixed z-50 top-0 lg:left-64 left-0 w-full bg-white shadow ">
        {/* Hamburger Menu */}

        <button
            onClick={toggleSidebar}
            className="p-4 text-gray-800 focus:outline-none lg:hidden "
        >
            {isOpen ? (
                <HiX className="text-2xl" />
            ) : (
                <HiMenuAlt3 className="text-2xl" />
            )}
        </button>
    </div>;
}