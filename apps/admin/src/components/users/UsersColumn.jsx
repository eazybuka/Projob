import React from "react";
import { format, isValid } from "date-fns";
import { ShieldCheck } from "lucide-react";
import UserAction from "./UserAction";

const parseUserDate = (dateVal) => {
    if (!dateVal) return null;
    if (dateVal?.seconds) {
        return new Date(dateVal.seconds * 1000 + (dateVal.nanoseconds || 0) / 1e6);
    }
    if (typeof dateVal === "string") {
        const clean = dateVal.split("at")[0].trim();
        const d = new Date(clean);
        if (isValid(d)) return d;
    }
    const d = new Date(dateVal);
    return isValid(d) ? d : null;
};

export const userColumns = [
    {
        accessorKey: "consumer",
        header: () => (
            <div className="flex gap-2 items-center">
                <span>User Profile</span>
            </div>
        ),
        cell: ({ row }) => {
            const { profilePhoto, userType, fullName, displayName } = row.original;
            const name = fullName || displayName || "Unnamed User";
            const type = (userType || "client").toLowerCase();

            return (
                <div className="flex gap-3 items-center">
                    {profilePhoto ? (
                        <img
                            src={profilePhoto}
                            alt={name}
                            className="w-10 h-10 rounded-full object-cover border border-gray-200 shadow-xs shrink-0"
                        />
                    ) : (
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary_b to-blue-700 text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-xs">
                            {name.charAt(0).toUpperCase()}
                        </div>
                    )}
                    <div className="min-w-0">
                        <p className="font-bold text-xs text-gray-900 truncate">
                            {name}
                        </p>
                        <p className="text-[11px] text-gray-500 capitalize">
                            {type}
                        </p>
                    </div>
                </div>
            );
        },
    },
    {
        accessorKey: "role",
        header: "Role / Specialization",
        cell: ({ row }) => (
            <div className="text-xs text-gray-700 font-medium">
                {row.original.role || "Standard Consumer"}
            </div>
        ),
    },
    {
        accessorKey: "phoneNumber",
        header: "Phone Number",
        cell: ({ row }) => (
            <div className="text-xs font-mono text-gray-600">
                {row.original.phoneNumber || "—"}
            </div>
        ),
    },
    {
        accessorKey: "dateCreated",
        header: "Joined Date",
        cell: ({ row }) => {
            const d = parseUserDate(row?.original?.dateCreated);
            return (
                <div className="text-xs text-gray-600">
                    {d && isValid(d) ? format(d, "MMM d, yyyy") : "—"}
                </div>
            );
        },
    },
    {
        accessorKey: "email",
        header: "Email",
        cell: ({ row }) => (
            <p className="text-xs text-gray-600 max-w-[150px] truncate">
                {row.original.email || "—"}
            </p>
        ),
    },
    {
        accessorKey: "status",
        header: "Certified",
        cell: ({ row }) => (
            row.original?.isCertified ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    <ShieldCheck className="w-3 h-3 text-emerald-600" />
                    Certified
                </span>
            ) : (
                <span className="inline-flex items-center text-[11px] font-medium text-gray-500 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded-full">
                    Standard
                </span>
            )
        ),
    },
    {
        accessorKey: "actions",
        header: () => <div className="text-right">Actions</div>,
        cell: ({ row }) => (
            <div className="flex justify-end">
                <UserAction row={row} />
            </div>
        ),
    },
];

export default userColumns;
