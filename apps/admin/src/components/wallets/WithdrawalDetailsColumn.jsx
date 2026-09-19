import WithdrawalAction from "./WithdrawalAction";

export const WithdrawalColumn = [
    {
        accessorKey: "id",
        header: "Withdrawal Id",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                {row.original.id || "nil"}
            </div>
        ),
    },
    {
        accessorKey: "amount",
        header: "Amount",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                ₦{row.original.amount || "nil"}
            </div>
        ),
    },
    {
        accessorKey: "status",
        header: " Status",
        cell: ({ row }) => (
            <div
                className={
                    row.original.status === "completed"
                        ? "text-green_1"
                        : row.original.status === "pending"
                            ? "text-yellow_1"
                            : " text-red_1"
                }
            >
                {row.original.status || "nil"}
            </div>
        ),
    },
    {
        accessorKey: "fromWallet",
        header: "Wallet Type",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                {row.original.fromWallet || "nil"}
            </div>
        ),
    },
    {
        accessorKey: "toAccountName",
        header: "WD. Account info",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                <p className="font-medium text-text_1">{row.original.accountName || row.original.toAccountName || "nil"} </p>
                <p className="font-mono text-xs text-text_3">{row.original.accountNumber || row.original.toAccountNo || "nil"} </p>
                <p className="text-xs text-text_3">{row.original.bankName || row.original.toBankName || "nil"} </p>
            </div>
        ),
    },
    {
        accessorKey: "",
        header: "Action",
        cell: ({ row }) => (
            <WithdrawalAction row={row} />
        ),
    },
];
