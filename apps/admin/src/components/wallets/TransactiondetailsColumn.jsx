import { format, isValid } from "date-fns";

export const TransactionColumn = [
    // {
    //     accessorKey: "consumer",
    //     header: () => {
    //         return (
    //             <div className="flex gap-5 items-center">
    //                 <p>Users</p>
    //             </div>
    //         );
    //     },
    //     cell: ({ row }) => {
    //         const { profilePhoto, userType, fullName } = row.original;
    //         // console.log("row", row?.original);

    //         return (
    //             <div className="flex gap-5 items-center ">
    //                 <img
    //                     src={
    //                         profilePhoto ||
    //                         "https://thumbs.dreamstime.com/b/vector-illustration-avatar-dummy-logo-collection-image-icon-stock-isolated-object-set-symbol-web-137160339.jpg"
    //                     }
    //                     alt="user"
    //                     className="w-14 h-14 rounded-full object-cover shadow"
    //                 />
    //                 <div className="">
    //                     <p className="font-medium text-sm text-text_1">
    //                         {fullName}
    //                     </p>
    //                     <p className="font-medium text-xs text-text_4">
    //                         {userType}
    //                     </p>
    //                 </div>
    //             </div>
    //         );
    //     },
    // },
    {
        accessorKey: "transactionId",
        header: "Transaction Id",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                {row.original.transactionId || "nil"}{" "}
            </div>
        ),
    },
    {
        accessorKey: "transactionAmount",
        header: "Amount",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                ₦{row.original.transactionAmount || "nil"}{" "}
            </div>
        ),
    },
    {
        accessorKey: "type",
        header: " Type",
        cell: ({ row }) => (
            <div
                className={
                    row.original.type === "credit"
                        ? "text-sm text-green_1"
                        : "text-sm text-red_1"
                }
            >
                {row.original.type || "nil"}{" "}
            </div>
        ),
    },
    {
        accessorKey: "wallet",
        header: "Wallet Type",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                {row.original.walletType || "nil"}{" "}
            </div>
        ),
    },
    {
        accessorKey: "dateCreated",
        header: "Date",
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
        },
    },
    {
        accessorKey: "description",
        header: "Description",
        cell: ({ row }) => (
            <div className="text-sm text-text_4 max-w-[300px] whitespace-break-spaces ">
                {row.original.description || "nil"}{" "}
            </div>
        ),
    },

    // {
    //     accessorKey: "phoneNumber",
    //     header: "Phone Number ",
    //     cell: ({ row }) => (
    //         <div>
    //             <p className="text-sm text-text_4">
    //                 {" "}
    //                 {row.original.phoneNumber}{" "}
    //             </p>
    //             {/* ; `row?.original?.transaction.amount` */}
    //         </div>
    //     ),
    // },
    // {
    //     accessorKey: "dateCreated",
    //     header: "Joined date",
    //     cell: ({ row }) => (
    //         <div>
    //             <p className="text-sm text-text_4">
    //                 {/* {format(new Date(row.original.dateCreated), "d MMMM, yyyy")} */}
    //                 {row.original.dateCreated.split("at")[0]}
    //             </p>
    //         </div>
    //     ),
    // },
    // {
    //     accessorKey: "email",
    //     header: "Email",
    //     cell: ({ row }) => {
    //         return (
    //             <p className="text-sm text-text_4 truncate">
    //                 {row.original.email}
    //             </p>
    //         );
    //     },
    // },
    // {
    //     accessorKey: "status",
    //     header: "Status",
    //     cell: ({ row }) => (
    //         <span
    //             className={
    //                 row.original?.isCertified
    //                     ? "text-green-500"
    //                     : "text-red-500 "
    //             }
    //         >
    //             {row.original?.isCertified ? "active" : "inactive"}
    //         </span>
    //     ),
    // },
    // {
    //     accessorKey: "",
    //     header: "Actions",
    //     cell: ({ row }) => (
    //         <div className="flex gap-3 items-center">
    //             <button
    //                 className="text-sm text-red-500 rounded-md"
    //                 onClick={() => {
    //                     confirm(
    //                         "Are you sure you want to deactivate this User",
    //                         toast.success("User deactivated")
    //                     );
    //                 }}
    //             >
    //                 <LuUserRoundX />
    //             </button>

    //             <Link to={`/users/${row.original.userId} `}>
    //                 <button className="text-sm text-primary_b_dark rounded-md">
    //                     <CgMoreO />
    //                 </button>
    //             </Link>
    //         </div>
    //     ),
    // },
];
