import OrderAction from "./OrderAction";
import { format, isValid } from "date-fns";

const formatOrderDate = (ts) => {
    if (!ts) return "—";
    if (ts.toDate && typeof ts.toDate === "function") {
        return format(ts.toDate(), "MMM d, yyyy");
    }
    if (ts.seconds) {
        return format(new Date(ts.seconds * 1000), "MMM d, yyyy");
    }
    const d = new Date(ts);
    if (isValid(d)) {
        return format(d, "MMM d, yyyy");
    }
    return "—";
};

const STATUS_CONFIG = {
    confirmed: { label: "Confirmed", bg: "bg-amber-100 text-amber-800 border-amber-300" },
    provider_en_route: { label: "En Route", bg: "bg-blue-100 text-blue-800 border-blue-300" },
    service_started: { label: "In Progress", bg: "bg-indigo-100 text-indigo-800 border-indigo-300" },
    completed: { label: "Completed", bg: "bg-purple-100 text-purple-800 border-purple-300" },
    approved: { label: "Approved", bg: "bg-emerald-100 text-emerald-800 border-emerald-300" },
    disputed: { label: "Disputed", bg: "bg-red-100 text-red-800 border-red-300 animate-pulse font-semibold" },
    refunded: { label: "Refunded", bg: "bg-gray-100 text-gray-800 border-gray-300" },
    pending: { label: "Pending", bg: "bg-amber-100 text-amber-800 border-amber-300" },
    cancelled: { label: "Cancelled", bg: "bg-red-100 text-red-800 border-red-300" },
};

export const orderColumns = [
    {
        accessorKey: "id",
        header: "Order ID",
        cell: ({ row }) => {
            const id = row.original.id || row.original.trackOrderId || "—";
            return (
                <div className="font-mono text-xs font-semibold text-text_4">
                    #{id.length > 10 ? `${id.slice(0, 8)}...` : id}
                </div>
            );
        },
    },
    {
        accessorKey: "service",
        header: "Service / Consultation",
        cell: ({ row }) => {
            const isConsultation = row.original.orderType === "consultation";
            const serviceName =
                row.original.consultationName ||
                row.original.expertiseType ||
                row.original.service?.subServiceName ||
                row.original.service?.serviceName ||
                (typeof row.original.services === "object" && row.original.services !== null
                    ? Object.values(row.original.services)?.[0]?.name
                    : null) ||
                row.original.name ||
                "Booking";

            return (
                <div className="flex items-center gap-1.5 max-w-[220px]">
                    {isConsultation && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                            Expert
                        </span>
                    )}
                    <div className="font-medium text-sm text-text_1 truncate" title={serviceName}>
                        {serviceName}
                    </div>
                </div>
            );
        },
    },
    {
        accessorKey: "userName",
        header: "Customer",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                {row.original.userName || row.original.creator || "—"}
            </div>
        ),
    },
    {
        accessorKey: "providerName",
        header: "Provider / Expert",
        cell: ({ row }) => (
            <div className="text-sm text-text_4">
                {row.original.providerName || row.original.expertName || (
                    <span className="text-xs text-gray-400 italic">Unassigned</span>
                )}
            </div>
        ),
    },
    {
        accessorKey: "totalAmount",
        header: "Amount",
        cell: ({ row }) => {
            const amount = Number(row.original.totalAmount || 0);
            return (
                <div className="text-sm font-semibold text-text_1">
                    ₦{amount.toLocaleString("en-NG")}
                </div>
            );
        },
    },
    {
        accessorKey: "orderStatus",
        header: "Status",
        cell: ({ row }) => {
            const statusKey = (row.original.orderStatus || row.original.status || "confirmed").toLowerCase();
            const config = STATUS_CONFIG[statusKey] || {
                label: statusKey,
                bg: "bg-gray-100 text-gray-800 border-gray-300",
            };

            return (
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs border ${config.bg}`}>
                    {config.label}
                </span>
            );
        },
    },
    {
        accessorKey: "createdAt",
        header: "Date",
        cell: ({ row }) => {
            const rawDate = row.original.createdAt || row.original.dateCreated;
            return (
                <div className="text-sm text-text_4 whitespace-nowrap">
                    {formatOrderDate(rawDate)}
                </div>
            );
        },
    },
    {
        accessorKey: "actions",
        header: "Actions",
        cell: ({ row }) => <OrderAction row={row} />,
    },
];
