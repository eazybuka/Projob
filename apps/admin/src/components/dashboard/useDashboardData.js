import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { collection, getDocs, query, orderBy, limit, where, getCountFromServer } from "firebase/firestore";
import { db } from "../../config/firebase";
import { useGlobalContext } from "../../context/ContextExport";

/**
 * Format a number into Nigerian Naira string
 */
export const formatNaira = (amount = 0) => {
    return new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "NGN",
        maximumFractionDigits: 0,
    }).format(amount || 0);
};

/**
 * Custom hook to compute dynamic admin dashboard analytics
 */
export function useDashboardData() {
    const {
        totalUsers: ctxTotalUsers,
        totalOrders: ctxTotalOrders,
        totalProviders: ctxTotalProviders,
        fetchCounts,
        orders: ctxOrders,
        getOrders: ctxGetOrders,
        users: ctxUsers,
        getAlluser: ctxGetAllUsers,
    } = useGlobalContext();

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [timeRange, setTimeRange] = useState("all"); // "7d" | "30d" | "6m" | "all"

    // Raw datasets
    const [rawOrders, setRawOrders] = useState([]);
    const [rawUsers, setRawUsers] = useState([]);
    const [pendingVerificationsCount, setPendingVerificationsCount] = useState(0);
    const [pendingWithdrawalsCount, setPendingWithdrawalsCount] = useState(0);
    const [pendingCoursesCount, setPendingCoursesCount] = useState(0);
    const [openDisputesCount, setOpenDisputesCount] = useState(0);

    const fetchCountsRef = useRef(fetchCounts);
    useEffect(() => {
        fetchCountsRef.current = fetchCounts;
    }, [fetchCounts]);

    // Fetch dashboard dataset
    const loadDashboardData = useCallback(async (isRefresh = false) => {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);

        try {
            // Trigger context counters safely
            if (fetchCountsRef.current) {
                fetchCountsRef.current().catch(() => {});
            }

            // Fetch orders
            const ordersRef = collection(db, "orders");
            const ordersSnap = await getDocs(query(ordersRef, orderBy("createdAt", "desc"), limit(300))).catch(async () => {
                // Fallback without orderBy in case index is building
                return await getDocs(query(ordersRef, limit(300)));
            });

            const fetchedOrders = ordersSnap.docs.map((d) => ({
                id: d.id,
                ...d.data(),
            }));
            setRawOrders(fetchedOrders);

            // Fetch recent users
            const usersRef = collection(db, "users");
            const usersSnap = await getDocs(query(usersRef, limit(100)));
            const fetchedUsers = usersSnap.docs.map((d) => ({
                id: d.id,
                ...d.data(),
            }));
            setRawUsers(fetchedUsers);

            // Fetch pending verifications
            try {
                const verifRef = collection(db, "verifications");
                const verifCount = await getCountFromServer(query(verifRef, where("status", "==", "pending")));
                setPendingVerificationsCount(verifCount.data().count || 0);
            } catch {
                // Try fallback to "verification" collection if name varies
                try {
                    const vRef = collection(db, "verification");
                    const vCount = await getCountFromServer(query(vRef, where("status", "==", "pending")));
                    setPendingVerificationsCount(vCount.data().count || 0);
                } catch {
                    setPendingVerificationsCount(0);
                }
            }

            // Fetch pending courses
            try {
                const coursesRef = collection(db, "courses");
                const coursesCount = await getCountFromServer(query(coursesRef, where("status", "==", "under_review")));
                setPendingCoursesCount(coursesCount.data().count || 0);
            } catch {
                setPendingCoursesCount(0);
            }

            // Calculate open disputes from orders
            let disputes = 0;
            fetchedOrders.forEach((o) => {
                const st = (o.status || o.orderStatus || "").toLowerCase();
                if (st === "disputed" || st === "in_dispute") disputes++;
            });
            setOpenDisputesCount(disputes);

        } catch (err) {
            console.error("Error loading admin dashboard data:", err);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        loadDashboardData();
    }, [loadDashboardData]);

    // Derived Financial & Operational Metrics
    const metrics = useMemo(() => {
        let totalRevenue = 0;
        let completedRevenue = 0;
        let completedOrders = 0;
        let inProgressOrders = 0;
        let pendingOrders = 0;
        let disputedOrders = 0;
        let cancelledOrders = 0;

        const now = new Date();
        const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

        let revLast30Days = 0;
        let revPrev30Days = 0;

        rawOrders.forEach((order) => {
            const amount = Number(
                order.totalAmount ||
                order.amount ||
                order.price ||
                order.cost ||
                order.paymentAmount ||
                0
            );

            const status = (order.orderStatus || order.status || "").toLowerCase();

            totalRevenue += amount;

            if (["completed", "delivered", "fulfilled", "approved"].includes(status)) {
                completedOrders++;
                completedRevenue += amount;
            } else if (["in_progress", "in-progress", "confirmed", "provider_en_route", "service_started", "ongoing"].includes(status)) {
                inProgressOrders++;
            } else if (["disputed", "in_dispute"].includes(status)) {
                disputedOrders++;
            } else if (["cancelled", "rejected", "declined"].includes(status)) {
                cancelledOrders++;
            } else {
                pendingOrders++;
            }

            // Date comparisons for trend
            const orderDate = order.createdAt?.toDate ? order.createdAt.toDate() : order.createdAt ? new Date(order.createdAt) : null;
            if (orderDate && !isNaN(orderDate.getTime())) {
                if (orderDate >= thirtyDaysAgo) {
                    revLast30Days += amount;
                } else if (orderDate >= sixtyDaysAgo && orderDate < thirtyDaysAgo) {
                    revPrev30Days += amount;
                }
            }
        });

        // Growth rate
        let revenueGrowthRate = 0;
        if (revPrev30Days > 0) {
            revenueGrowthRate = Math.round(((revLast30Days - revPrev30Days) / revPrev30Days) * 100);
        } else if (revLast30Days > 0) {
            revenueGrowthRate = 100;
        }

        const totalOrdersCount = rawOrders.length || ctxTotalOrders || 0;
        const completionRate = totalOrdersCount > 0 ? Math.round((completedOrders / totalOrdersCount) * 100) : 0;
        const averageOrderValue = totalOrdersCount > 0 ? Math.round(totalRevenue / totalOrdersCount) : 0;

        // User breakdown
        const totalUsersCount = ctxTotalUsers || rawUsers.length || 0;
        let verifiedUsers = 0;
        let providerUsers = 0;
        rawUsers.forEach((u) => {
            if (u.verified === true || u.isVerified === true) verifiedUsers++;
            if (u.role === "provider") providerUsers++;
        });

        return {
            totalRevenue,
            completedRevenue,
            revLast30Days,
            revenueGrowthRate,
            averageOrderValue,
            totalOrders: totalOrdersCount,
            completedOrders,
            inProgressOrders,
            pendingOrders,
            disputedOrders,
            cancelledOrders,
            completionRate,
            totalUsers: totalUsersCount,
            verifiedUsers,
            providerUsers,
            totalProviders: ctxTotalProviders || providerUsers || 0,
        };
    }, [rawOrders, rawUsers, ctxTotalOrders, ctxTotalUsers, ctxTotalProviders]);

    // Time-series Monthly / Weekly Aggregation for Area Chart
    const timeSeriesData = useMemo(() => {
        // Build map of last 6 months or 7 days
        const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const now = new Date();
        const dataMap = {};

        // Prepopulate last 6 calendar months
        for (let i = 5; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const key = `${monthNames[d.getMonth()]} ${d.getFullYear().toString().slice(2)}`;
            dataMap[key] = { label: key, revenue: 0, orders: 0, sortDate: d.getTime() };
        }

        // Aggregate actual orders
        rawOrders.forEach((order) => {
            const amount = Number(order.totalAmount || order.amount || order.price || 0);
            const orderDate = order.createdAt?.toDate ? order.createdAt.toDate() : order.createdAt ? new Date(order.createdAt) : null;

            if (orderDate && !isNaN(orderDate.getTime())) {
                const key = `${monthNames[orderDate.getMonth()]} ${orderDate.getFullYear().toString().slice(2)}`;
                if (dataMap[key]) {
                    dataMap[key].revenue += amount;
                    dataMap[key].orders += 1;
                } else {
                    // Include if within reasonable historical range
                    const d = new Date(orderDate.getFullYear(), orderDate.getMonth(), 1);
                    dataMap[key] = { label: key, revenue: amount, orders: 1, sortDate: d.getTime() };
                }
            }
        });

        const sorted = Object.values(dataMap).sort((a, b) => a.sortDate - b.sortDate);
        return sorted.slice(-6); // Last 6 points
    }, [rawOrders]);

    // Order Status Distribution for Donut Chart
    const statusDistribution = useMemo(() => {
        const items = [
            { id: "completed", label: "Completed", value: metrics.completedOrders, color: "#10B981" }, // Emerald
            { id: "in_progress", label: "In Progress", value: metrics.inProgressOrders, color: "#3B82F6" }, // Blue
            { id: "pending", label: "Pending", value: metrics.pendingOrders, color: "#F59E0B" }, // Amber
            { id: "disputed", label: "Disputed", value: metrics.disputedOrders, color: "#EF4444" }, // Red
            { id: "cancelled", label: "Cancelled", value: metrics.cancelledOrders, color: "#6B7280" }, // Gray
        ];

        const total = items.reduce((acc, curr) => acc + curr.value, 0);

        return items.map((item) => ({
            ...item,
            percentage: total > 0 ? Math.round((item.value / total) * 100) : 0,
        }));
    }, [metrics]);

    // Top recent orders with formatted fields
    const recentOrders = useMemo(() => {
        return rawOrders.slice(0, 8).map((o) => {
            const date = o.createdAt?.toDate
                ? o.createdAt.toDate()
                : o.createdAt
                ? new Date(o.createdAt)
                : null;

            return {
                id: o.id,
                trackOrderId: o.trackOrderId || o.id?.slice(0, 8),
                serviceName:
                    o.service?.subServiceName ||
                    o.service?.serviceName ||
                    (typeof o.services === "object" && o.services !== null ? Object.values(o.services)?.[0]?.name : "") ||
                    o.name ||
                    "Professional Service",
                customerName: o.userName || o.creator || o.userEmail || "Customer",
                providerName: o.providerName || "Assigned Provider",
                amount: Number(o.totalAmount || o.amount || o.price || 0),
                status: (o.orderStatus || o.status || "pending").toLowerCase(),
                formattedDate: date ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Recent",
            };
        });
    }, [rawOrders]);

    // Top recent users with formatted fields
    const recentUsers = useMemo(() => {
        return rawUsers.slice(0, 8).map((u) => {
            const date = u.dateCreated?.toDate
                ? u.dateCreated.toDate()
                : u.createdAt?.toDate
                ? u.createdAt.toDate()
                : u.dateCreated
                ? new Date(u.dateCreated)
                : null;

            return {
                id: u.id,
                fullName: u.fullName || u.name || `${u.firstName || ""} ${u.lastName || ""}`.trim() || "New User",
                email: u.email || "No email",
                role: u.role || "client",
                verified: u.verified === true || u.isVerified === true,
                formattedDate: date ? date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "Recent",
            };
        });
    }, [rawUsers]);

    return {
        loading,
        refreshing,
        refresh: () => loadDashboardData(true),
        timeRange,
        setTimeRange,
        metrics,
        timeSeriesData,
        statusDistribution,
        recentOrders,
        recentUsers,
        pendingVerificationsCount,
        pendingWithdrawalsCount,
        pendingCoursesCount,
        openDisputesCount,
    };
}
