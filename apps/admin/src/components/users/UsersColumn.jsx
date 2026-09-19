import { format, isValid } from "date-fns";
import UserAction from "./UserAction";

export const userColumns = [
    {
        accessorKey: "consumer",
        header: () => {
            return (
                <div className="flex gap-5 items-center">
                    <p>Users</p>
                </div>
            );
        },
        cell: ({ row }) => {
            const { profilePhoto, userType, fullName } = row.original;
            // console.log("row", row?.original);

            return (
                <div className="flex gap-5 items-center ">
                    <img
                        src={
                            profilePhoto ||
                            "https://thumbs.dreamstime.com/b/vector-illustration-avatar-dummy-logo-collection-image-icon-stock-isolated-object-set-symbol-web-137160339.jpg"
                        }
                        alt="user"
                        className="w-14 h-14 rounded-full object-cover shadow"
                    />
                    <div className="">
                        <p className="font-medium text-sm text-text_1">
                            {fullName}
                        </p>
                        <p className="font-medium text-xs text-text_4">
                            {userType}
                        </p>
                    </div>
                </div>
            );
        },
    },
    {
        accessorKey: "role",
        header: "User Role",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                {row.original.role || "nil"}{" "}
            </div>
        ),
    },

    {
        accessorKey: "phoneNumber",
        header: "Phone Number ",
        cell: ({ row }) => (
            <div>
                <p className="text-sm text-text_4">
                    {" "}
                    {row.original.phoneNumber}{" "}
                </p>
                {/* ; `row?.original?.transaction.amount` */}
            </div>
        ),
    },
    {
        accessorKey: "dateCreated",
        header: "Joined date",
        cell: ({ row }) => {
            const date = new Date(row?.original?.dateCreated?.seconds * 1000 + row?.original?.dateCreated?.nanoseconds / 1e6);
            return (
                <div>
                    <p className="text-sm text-text_4">
                        {isValid(date) && format(new Date(date), "do MMMM, yyyy")}
                        {/* {row?.original?.dateCreated?.split("at")[0]} */}
                    </p>
                </div>
            )
        }


    },
    {
        accessorKey: "email",
        header: "Email",
        cell: ({ row }) => {
            return (
                <p className="text-sm text-text_4 max-w-[140px] truncate">
                    {row.original.email}
                </p>
            );
        },
    },
    {
        accessorKey: "status",
        header: "Certified",
        cell: ({ row }) => (
            <span
                className={
                    row.original?.isCertified
                        ? "text-green-500"
                        : "text-red-500 "
                }
            >
                {row.original?.isCertified ? "True" : "false"}
            </span>
        ),
    },
    {
        accessorKey: "",
        header: "Actions",
        cell: ({ row }) => (
            <UserAction row={row} />
        ),
    },
];
