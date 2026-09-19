import { formatDate } from "../../lib/func"
import OrderAction from "./OrderAction";


export const orderColumns = [

    {
        accessorKey: "name",
        header: "Order Name",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                {row.original.name || "nil"}{" "}
            </div>
        ),
    },



    {
        accessorKey: "services",
        header: "services",
        cell: ({ row }) => {
            const serviceName = Object.values(row.original.services)
            return (<div>
                <p className="text-sm text-text_4">
                    {" "}
                    {serviceName?.[0]?.name}{" "}
                </p>
                {/* ; `row?.original?.transaction.amount` */}
            </div>)
        },
    },
    {
        accessorKey: "creator",
        header: "Order Creator ",
        cell: ({ row }) => (
            <div>
                <p className="text-sm text-text_4">
                    {" "}
                    {row.original.creator}{" "}
                </p>
                {/* ; `row?.original?.transaction.amount` */}
            </div>
        ),
    },
    {
        accessorKey: "dateCreated",
        header: "Order Date",
        cell: ({ row }) => (
            <div>
                <p className="text-sm text-text_4">

                    {formatDate(row.original.dateCreated)}
                </p>
            </div>
        ),
    },
    {
        accessorKey: "status",
        header: "Order Status",
        cell: ({ row }) => {
            const { status } = row.original
            return (<span

                className={
                    status === "Completed"
                        ? "text-green-500"
                        : status === "Pending"
                            ? "text-yellow_1"
                            : "text-red-500 "
                }
            >
                {status}
            </span >)
        }
    },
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

    {
        accessorKey: "",
        header: "Actions",
        cell: ({ row }) => (
            <OrderAction row={row} />
        ),
    },
];
