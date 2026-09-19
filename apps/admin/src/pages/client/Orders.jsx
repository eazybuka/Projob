import { CiSearch } from "react-icons/ci";
import CustomTable from "../../components/common/CustomTable";
import { useEffect, useState, useMemo } from "react";
import { orderColumns } from "../../components/orders/OrdersColumn";
import { useGlobalContext } from "../../context/ContextExport";
import { AlertTriangle, Clock, CheckCircle2, ShoppingBag } from "lucide-react";

export const Orders = () => {
    const {
        orders: orderData,
        isGettingOrders,
        getOrders
    } = useGlobalContext();

    useEffect(() => {
        getOrders();
    }, []);

    const [searchTerm, setSearchTerm] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [filteredData, setFilteredData] = useState([]);

    // Derived counts
    const metrics = useMemo(() => {
        const total = orderData?.length || 0;
        let inProgress = 0;
        let approved = 0;
        let disputed = 0;

        orderData?.forEach((o) => {
            const st = (o.orderStatus || o.status || "").toLowerCase();
            if (["confirmed", "provider_en_route", "service_started"].includes(st)) inProgress++;
            if (["completed", "approved"].includes(st)) approved++;
            if (st === "disputed") disputed++;
        });

        return { total, inProgress, approved, disputed };
    }, [orderData]);

    // Filter data based on search term and status filter
    useEffect(() => {
        if (!orderData) {
            setFilteredData([]);
            return;
        }

        const results = orderData.filter((item) => {
            const serviceName =
                item.service?.subServiceName ||
                item.service?.serviceName ||
                (typeof item.services === "object" && item.services !== null
                    ? Object.values(item.services)?.[0]?.name
                    : "") ||
                item.name ||
                "";
            const userName = item.userName || item.creator || "";
            const providerName = item.providerName || "";
            const id = item.id || item.trackOrderId || "";

            const term = searchTerm.toLowerCase().trim();
            const matchesSearch =
                !term ||
                id.toLowerCase().includes(term) ||
                serviceName.toLowerCase().includes(term) ||
                userName.toLowerCase().includes(term) ||
                providerName.toLowerCase().includes(term);

            const itemStatus = (item.orderStatus || item.status || "").toLowerCase();
            const matchesStatus = statusFilter
                ? itemStatus === statusFilter.toLowerCase()
                : true;

            return matchesSearch && matchesStatus;
        });

        setFilteredData(results);
    }, [searchTerm, statusFilter, orderData]);

    const handleSearch = (e) => {
        setSearchTerm(e.target.value);
    };

    const handleStatusChange = (e) => {
        setStatusFilter(e.target.value);
    };

    return (
        <div className="pb-20">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-xl text-text_1 font-semibold">Service Orders</h1>
                    <p className="text-sm text-text_2 mt-1">
                        Monitor live service bookings, tracking progress, and dispute resolutions.
                    </p>
                </div>
            </div>

            {/* Metric Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6">
                <div className="bg-white border rounded-xl p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-text_3 font-medium">Total Orders</span>
                        <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                            <ShoppingBag className="w-4 h-4" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold mt-2 text-text_1">{metrics.total}</p>
                </div>

                <div className="bg-white border rounded-xl p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-text_3 font-medium">In Progress</span>
                        <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                            <Clock className="w-4 h-4" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold mt-2 text-text_1">{metrics.inProgress}</p>
                </div>

                <div className="bg-white border rounded-xl p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-text_3 font-medium">Completed / Approved</span>
                        <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                            <CheckCircle2 className="w-4 h-4" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold mt-2 text-text_1">{metrics.approved}</p>
                </div>

                <div className={`border rounded-xl p-4 shadow-sm cursor-pointer transition-colors ${metrics.disputed > 0 ? "bg-red-50/50 border-red-200 hover:bg-red-50" : "bg-white"}`}
                    onClick={() => setStatusFilter(statusFilter === "disputed" ? "" : "disputed")}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-red-600 font-semibold">Disputed Orders</span>
                        <div className="w-8 h-8 rounded-lg bg-red-100 text-red-600 flex items-center justify-center">
                            <AlertTriangle className="w-4 h-4" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold mt-2 text-red-600">{metrics.disputed}</p>
                </div>
            </div>

            {/* Dispute Callout Banner if any exist */}
            {metrics.disputed > 0 && statusFilter !== "disputed" && (
                <div className="mt-5 p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between text-sm text-red-800">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                        <span>
                            <strong>{metrics.disputed} order(s)</strong> require admin attention due to customer disputes.
                        </span>
                    </div>
                    <button
                        onClick={() => setStatusFilter("disputed")}
                        className="text-xs font-semibold bg-red-600 text-white px-3 py-1.5 rounded-lg hover:bg-red-700 transition"
                    >
                        View Disputed Orders
                    </button>
                </div>
            )}

            <div className="mt-8">
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-4">
                    {/* Search Input */}
                    <div className="relative w-full sm:w-auto">
                        <input
                            name="search"
                            type="text"
                            className="input pl-8 py-2 w-full sm:w-[280px]"
                            value={searchTerm}
                            onChange={handleSearch}
                            placeholder="Search by order ID, customer, provider..."
                        />
                        <CiSearch className="absolute top-1/2 -translate-y-1/2 text-lg left-2.5 text-gray-400" />
                    </div>

                    {/* Status Filter Dropdown */}
                    <div className="w-full sm:w-auto flex items-center gap-2">
                        <label className="text-xs text-text_3 font-medium whitespace-nowrap">Filter Status:</label>
                        <select
                            name="status"
                            className="border input px-3 py-2 text-sm rounded-lg w-full sm:w-auto"
                            aria-label="Filter status"
                            value={statusFilter}
                            onChange={handleStatusChange}
                        >
                            <option value="">All Statuses</option>
                            <option value="confirmed">Confirmed</option>
                            <option value="provider_en_route">En Route</option>
                            <option value="service_started">In Progress</option>
                            <option value="completed">Completed</option>
                            <option value="approved">Approved</option>
                            <option value="disputed">⚠️ Disputed</option>
                            <option value="refunded">Refunded</option>
                        </select>
                    </div>
                </div>

                {/* Data Table */}
                <CustomTable
                    isPaginated={true}
                    data={filteredData}
                    columns={orderColumns}
                    showAnimation={isGettingOrders}
                />
            </div>
        </div>
    );
};
export default Orders;
