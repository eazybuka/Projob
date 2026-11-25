import React, { useEffect, useState, useMemo } from "react";
import {
    collection,
    query,
    onSnapshot,
    doc,
    updateDoc,
    deleteDoc,
    serverTimestamp,
    setDoc,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "../../config/firebase";
import {
    Store,
    Package,
    ShieldCheck,
    Truck,
    Search,
    Filter,
    CheckCircle2,
    AlertTriangle,
    XCircle,
    Eye,
    EyeOff,
    Star,
    DollarSign,
    RotateCcw,
    Trash2,
    Tag,
    Plus,
    Pencil,
    FolderPlus,
    Layers,
    SlidersHorizontal,
} from "lucide-react";
import toast from "react-hot-toast";
import CategoryModal, { PRESET_ICONS } from "./components/CategoryModal";
import ShippingAdminPanel from "../../components/shipping/ShippingAdminPanel";
import CouponsAdminPanel from "../../components/coupons/CouponsAdminPanel";
import PromotersAdminPanel from "../../components/promoters/PromotersAdminPanel";
import PromoReportAdminPanel from "../../components/promoters/PromoReportAdminPanel";
import ReferralsAdminPanel from "../../components/referrals/ReferralsAdminPanel";
import FlashSalesAdminPanel from "../../components/flashSales/FlashSalesAdminPanel";
import BoostsAdminPanel from "../../components/boosts/BoostsAdminPanel";
import TeamBuysAdminPanel from "../../components/teamBuys/TeamBuysAdminPanel";
import OrderLifecycleAdminPanel from "../../components/orders/OrderLifecycleAdminPanel";

export default function MarketplaceAdminPage() {
    const [products, setProducts] = useState([]);
    const [orders, setOrders] = useState([]);
    const [categories, setCategories] = useState([]);
    const [loading, setLoading] = useState(true);

    const [activeTab, setActiveTab] = useState("products");
    const [searchTerm, setSearchTerm] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");

    // Category modal & filter state
    const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
    const [editingCategory, setEditingCategory] = useState(null);
    const [categorySearchTerm, setCategorySearchTerm] = useState("");

    // 1. Listen to products
    useEffect(() => {
        const prodRef = collection(db, "products");
        const unsub = onSnapshot(
            prodRef,
            (snap) => {
                const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
                setProducts(list);
                setLoading(false);
            },
            (err) => console.error("Admin products error:", err)
        );
        return () => unsub();
    }, []);

    // 2. Listen to orders
    useEffect(() => {
        const orderRef = collection(db, "product_orders");
        const unsub = onSnapshot(
            orderRef,
            (snap) => {
                const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
                list.sort((a, b) => {
                    const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
                    const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
                    return timeB - timeA;
                });
                setOrders(list);
            },
            (err) => console.error("Admin orders error:", err)
        );
        return () => unsub();
    }, []);

    // 3. Listen to categories
    useEffect(() => {
        const catRef = collection(db, "product_categories");
        const unsub = onSnapshot(catRef, (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            list.sort((a, b) => (a.order || 0) - (b.order || 0));
            setCategories(list);
        });
        return () => unsub();
    }, []);

    // Product actions
    const handleToggleFeatured = async (product) => {
        try {
            await updateDoc(doc(db, "products", product.id), {
                featured: !product.featured,
                updatedAt: serverTimestamp(),
            });
            toast.success(product.featured ? "Removed from featured" : "Marked as featured on homepage!");
        } catch (err) {
            toast.error("Failed to update featured status");
        }
    };

    const handleToggleSuspend = async (product) => {
        const nextStatus = product.status === "suspended" ? "active" : "suspended";
        try {
            await updateDoc(doc(db, "products", product.id), {
                status: nextStatus,
                updatedAt: serverTimestamp(),
            });
            toast.success(`Product ${nextStatus === "suspended" ? "suspended" : "reactivated"}`);
        } catch (err) {
            toast.error("Failed to update status");
        }
    };

    const handleDeleteProduct = async (product) => {
        if (!window.confirm(`Delete product "${product.title}" permanently?`)) return;
        try {
            await deleteDoc(doc(db, "products", product.id));
            toast.success("Product deleted");
        } catch (err) {
            toast.error("Failed to delete product");
        }
    };

    // Escrow admin overrides
    const handleAdminReleaseEscrow = async (order) => {
        if (!window.confirm(`Admin Escrow Release: Payout ₦${order.totalAmount.toLocaleString("en-NG")} directly to seller (${order.providerName})?`)) {
            return;
        }

        try {
            // The server re-checks that escrow is still held, so a double click can never pay twice.
            const settleFn = httpsCallable(functions, "adminSettleProductOrder");
            await settleFn({ orderId: order.id, resolution: "release" });

            toast.success("Escrow funds released to seller wallet!");
        } catch (err) {
            console.error("Admin escrow release error:", err);
            toast.error(err.message || "Failed to release escrow");
        }
    };

    const handleAdminRefundEscrow = async (order) => {
        if (!window.confirm(`Admin Escrow Refund: Refund ₦${order.totalAmount.toLocaleString("en-NG")} back to buyer (${order.buyerName})?`)) {
            return;
        }

        try {
            const settleFn = httpsCallable(functions, "adminSettleProductOrder");
            await settleFn({ orderId: order.id, resolution: "refund" });

            toast.success("Escrow refunded to buyer wallet!");
        } catch (err) {
            console.error("Admin escrow refund error:", err);
            toast.error(err.message || "Failed to refund escrow");
        }
    };

    // Delivered orders: the buyer is refunded in full and the seller's payout,
    // any promoter commission and EazyBuka's share are taken back (from the
    // 48-hour holds, or from wallets once paid out).
    const handleAdminRefundDelivered = async (order) => {
        const reason = window.prompt(
            `Refund delivered order ₦${order.totalAmount.toLocaleString("en-NG")} to ${order.buyerName}? ` +
            "The seller's payout and any promoter commission are taken back. Reason (the buyer, seller and promoter see it):"
        )?.trim();
        if (!reason) return;
        try {
            await httpsCallable(functions, "adminRefundDeliveredProductOrder")({ orderId: order.id, reason });
            toast.success("Delivered order refunded to the buyer's wallet");
        } catch (err) {
            console.error("Admin refund after delivery error:", err);
            toast.error(err.message || "Failed to refund the order");
        }
    };

    // Category CRUD Actions
    const handleOpenCreateCategory = () => {
        setEditingCategory(null);
        setIsCategoryModalOpen(true);
    };

    const handleOpenEditCategory = (cat) => {
        setEditingCategory(cat);
        setIsCategoryModalOpen(true);
    };

    const handleSaveCategory = async (catData) => {
        const docRef = doc(db, "product_categories", catData.id);
        await setDoc(docRef, {
            ...catData,
            updatedAt: serverTimestamp(),
        }, { merge: true });
    };

    const handleToggleCategoryActive = async (cat) => {
        const nextActive = cat.isActive === false ? true : false;
        try {
            await updateDoc(doc(db, "product_categories", cat.id), {
                isActive: nextActive,
                updatedAt: serverTimestamp(),
            });
            toast.success(`Department "${cat.name}" is now ${nextActive ? "Active" : "Disabled"}`);
        } catch (err) {
            console.error("Error toggling category status:", err);
            toast.error("Failed to update category status");
        }
    };

    const handleDeleteCategory = async (cat) => {
        const assignedProducts = products.filter((p) => p.categoryId === cat.id);
        const warning = assignedProducts.length > 0
            ? `Warning: There are ${assignedProducts.length} product(s) currently tagged under "${cat.name}".\n\nDeleting this department will unassign them from this category. Are you sure you want to permanently delete "${cat.name}"?`
            : `Are you sure you want to permanently delete the department "${cat.name}"?`;

        if (!window.confirm(warning)) return;

        try {
            await deleteDoc(doc(db, "product_categories", cat.id));
            toast.success(`Department "${cat.name}" deleted successfully`);
        } catch (err) {
            console.error("Error deleting category:", err);
            toast.error("Failed to delete category");
        }
    };

    // Filter categories
    const filteredCategories = useMemo(() => {
        if (!categorySearchTerm.trim()) return categories;
        const q = categorySearchTerm.toLowerCase();
        return categories.filter(
            (c) =>
                c.name?.toLowerCase().includes(q) ||
                c.slug?.toLowerCase().includes(q) ||
                c.description?.toLowerCase().includes(q) ||
                c.subcategories?.some((s) => s.name?.toLowerCase().includes(q))
        );
    }, [categories, categorySearchTerm]);

    // KPIs
    const totalGMV = orders
        .filter((o) => o.paymentStatus === "escrow_held" || o.paymentStatus === "escrow_released")
        .reduce((sum, o) => sum + (o.totalAmount || 0), 0);

    const activeListings = products.filter((p) => p.status === "active").length;
    const escrowHeldTotal = orders
        .filter((o) => o.paymentStatus === "escrow_held")
        .reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const disputedOrdersCount = orders.filter((o) => o.deliveryStatus === "disputed").length;

    // Filtered lists
    const filteredProducts = products.filter((p) => {
        const matchesQuery =
            p.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
            p.providerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
            p.categoryName.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesStatus = statusFilter === "all" || p.status === statusFilter;
        return matchesQuery && matchesStatus;
    });

    const filteredOrders = orders.filter((o) => {
        const matchesQuery =
            o.orderNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
            o.buyerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
            o.providerName.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesStatus = statusFilter === "all" || o.deliveryStatus === statusFilter;
        return matchesQuery && matchesStatus;
    });

    return (
        <div className="p-4 sm:p-6 lg:p-8 space-y-6">
            {/* Header */}
            <div>
                <h1 className="text-2xl font-black text-gray-900 tracking-tight flex items-center gap-2">
                    <Store className="w-7 h-7 text-amber-600" />
                    <span>Marketplace Administration & Escrow Desk</span>
                </h1>
                <p className="text-xs text-gray-500 mt-1">
                    Manage multi-vendor product listings, departments, and mediate escrow order settlements.
                </p>
            </div>

            {/* KPI METRIC CARDS */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="p-4 rounded-2xl bg-white border border-gray-200 shadow-xs space-y-1">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                        Marketplace GMV
                    </span>
                    <div className="text-xl font-black text-gray-950">
                        ₦{totalGMV.toLocaleString("en-NG")}
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200 shadow-xs space-y-1">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                        Active Products
                    </span>
                    <div className="text-xl font-black text-emerald-600">{activeListings}</div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200 shadow-xs space-y-1">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                        Escrow in Custody
                    </span>
                    <div className="text-xl font-black text-amber-600">
                        ₦{escrowHeldTotal.toLocaleString("en-NG")}
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-gray-200 shadow-xs space-y-1">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                        Disputed Orders
                    </span>
                    <div className="text-xl font-black text-rose-600">{disputedOrdersCount}</div>
                </div>
            </div>

            {/* TABS */}
            <div className="flex items-center gap-2 border-b border-gray-200">
                <button
                    onClick={() => {
                        setActiveTab("products");
                        setStatusFilter("all");
                    }}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "products"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Product Listings ({products.length})
                </button>
                <button
                    onClick={() => {
                        setActiveTab("orders");
                        setStatusFilter("all");
                    }}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "orders"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Orders & Escrow ({orders.length})
                </button>
                <button
                    onClick={() => {
                        setActiveTab("categories");
                        setStatusFilter("all");
                    }}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "categories"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Departments & Categories ({categories.length})
                </button>
                <button
                    onClick={() => setActiveTab("shipping")}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "shipping"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Checkout & Delivery
                </button>
                <button
                    onClick={() => setActiveTab("coupons")}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "coupons"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Coupons
                </button>
                <button
                    onClick={() => setActiveTab("promoters")}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "promoters"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Promoters
                </button>
                <button
                    onClick={() => setActiveTab("commission")}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "commission"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Commission
                </button>
                <button
                    onClick={() => setActiveTab("invites")}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "invites"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Invites
                </button>
                <button
                    onClick={() => setActiveTab("flash")}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "flash"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Flash Sales
                </button>
                <button
                    onClick={() => setActiveTab("boosts")}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "boosts"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Boosts
                </button>
                <button
                    onClick={() => setActiveTab("teams")}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "teams"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Team Buys
                </button>
                <button
                    onClick={() => setActiveTab("lifecycle")}
                    className={`py-3 px-4 font-bold text-xs border-b-2 transition-all cursor-pointer ${
                        activeTab === "lifecycle"
                            ? "border-amber-500 text-amber-900 font-black"
                            : "border-transparent text-gray-500 hover:text-gray-900"
                    }`}
                >
                    Stuck Orders &amp; Timings
                </button>
            </div>

            {/* TAB 5: COUPONS */}
            {activeTab === "coupons" && <CouponsAdminPanel />}

            {/* TAB 6: PROMOTERS */}
            {activeTab === "promoters" && <PromotersAdminPanel />}

            {/* TAB 7: PROMOTER COMMISSION */}
            {activeTab === "commission" && <PromoReportAdminPanel />}

            {/* TAB 8: INVITE-A-FRIEND REWARDS */}
            {activeTab === "invites" && <ReferralsAdminPanel />}

            {/* TAB 9: FLASH SALES */}
            {activeTab === "flash" && <FlashSalesAdminPanel />}

            {/* TAB 10: PAID BOOSTS */}
            {activeTab === "boosts" && <BoostsAdminPanel />}

            {/* TAB 11: TEAM BUYING */}
            {activeTab === "teams" && <TeamBuysAdminPanel />}

            {/* TAB 12: ORDER LIFECYCLE (spec 0009) */}
            {activeTab === "lifecycle" && <OrderLifecycleAdminPanel />}

            {/* TAB 4: SHIPPING & DELIVERY */}
            {activeTab === "shipping" && <ShippingAdminPanel products={products} />}

            {/* TAB 1: PRODUCT LISTINGS */}
            {activeTab === "products" && (
                <div className="space-y-4">
                    {/* Filter bar */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-gray-200">
                        <div className="relative flex-1 max-w-md">
                            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Search by title, provider, or category..."
                                className="w-full pl-9 pr-4 py-1.5 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:outline-hidden"
                            />
                        </div>

                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-gray-700 cursor-pointer"
                        >
                            <option value="all">All Statuses</option>
                            <option value="active">Active</option>
                            <option value="draft">Draft</option>
                            <option value="suspended">Suspended</option>
                            <option value="out_of_stock">Out of Stock</option>
                        </select>
                    </div>

                    <div className="rounded-2xl bg-white border border-gray-200 overflow-hidden shadow-xs">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-gray-50 border-b border-gray-200 font-black text-gray-500 uppercase tracking-wider">
                                <tr>
                                    <th className="py-3 px-4">Item</th>
                                    <th className="py-3 px-4">Provider / Store</th>
                                    <th className="py-3 px-4">Department</th>
                                    <th className="py-3 px-4">Price</th>
                                    <th className="py-3 px-4">Stock</th>
                                    <th className="py-3 px-4">Featured</th>
                                    <th className="py-3 px-4">Status</th>
                                    <th className="py-3 px-4 text-right">Moderation Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {filteredProducts.map((p) => (
                                    <tr key={p.id} className="hover:bg-gray-50/60">
                                        <td className="py-3 px-4">
                                            <div className="flex items-center gap-2.5">
                                                <img
                                                    src={p.thumbnailUrl || (p.images && p.images[0]) || "/placeholder-product.png"}
                                                    alt={p.title}
                                                    className="w-10 h-10 rounded-lg object-cover border border-gray-200 shrink-0"
                                                />
                                                <div className="min-w-0 max-w-xs">
                                                    <p className="font-bold text-gray-950 truncate">{p.title}</p>
                                                    <span className="text-[10px] text-gray-400">Condition: {p.condition}</span>
                                                </div>
                                            </div>
                                        </td>

                                        <td className="py-3 px-4 font-bold text-gray-700">{p.providerName}</td>
                                        <td className="py-3 px-4 text-gray-600">{p.categoryName}</td>
                                        <td className="py-3 px-4 font-black text-gray-950">
                                            ₦{Number(p.price).toLocaleString("en-NG")}
                                        </td>
                                        <td className="py-3 px-4 font-bold">{p.stock} units</td>
                                        <td className="py-3 px-4">
                                            <button
                                                onClick={() => handleToggleFeatured(p)}
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition-all ${
                                                    p.featured
                                                        ? "bg-amber-400 text-gray-950 font-black shadow-xs"
                                                        : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                                                }`}
                                            >
                                                {p.featured ? "★ Featured" : "+ Feature"}
                                            </button>
                                        </td>
                                        <td className="py-3 px-4">
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${
                                                    p.status === "active"
                                                        ? "bg-emerald-100 text-emerald-800"
                                                        : p.status === "suspended"
                                                        ? "bg-rose-100 text-rose-800"
                                                        : "bg-gray-100 text-gray-700"
                                                }`}
                                            >
                                                {p.status}
                                            </span>
                                        </td>
                                        <td className="py-3 px-4 text-right">
                                            <div className="flex items-center justify-end gap-1.5">
                                                <button
                                                    onClick={() => handleToggleSuspend(p)}
                                                    className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                                                        p.status === "suspended"
                                                            ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                                            : "bg-amber-50 text-amber-800 hover:bg-amber-100"
                                                    }`}
                                                >
                                                    {p.status === "suspended" ? "Reactivate" : "Suspend"}
                                                </button>

                                                <button
                                                    onClick={() => handleDeleteProduct(p)}
                                                    className="p-1 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                                    title="Delete Listing"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* TAB 2: ORDERS & ESCROW DESK */}
            {activeTab === "orders" && (
                <div className="space-y-4">
                    <div className="rounded-2xl bg-white border border-gray-200 overflow-hidden shadow-xs">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-gray-50 border-b border-gray-200 font-black text-gray-500 uppercase tracking-wider">
                                <tr>
                                    <th className="py-3 px-4">Order #</th>
                                    <th className="py-3 px-4">Buyer</th>
                                    <th className="py-3 px-4">Seller</th>
                                    <th className="py-3 px-4">Amount</th>
                                    <th className="py-3 px-4">Delivery PIN</th>
                                    <th className="py-3 px-4">Escrow Status</th>
                                    <th className="py-3 px-4">Delivery Status</th>
                                    <th className="py-3 px-4 text-right">Admin Escrow Override</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {filteredOrders.map((ord) => (
                                    <tr key={ord.id} className="hover:bg-gray-50/60">
                                        <td className="py-3 px-4 font-black text-gray-900">
                                            #{ord.orderNumber}
                                        </td>
                                        <td className="py-3 px-4">
                                            <p className="font-bold text-gray-900">{ord.buyerName}</p>
                                            <p className="text-[10px] text-gray-400">{ord.buyerPhone}</p>
                                        </td>
                                        <td className="py-3 px-4 font-bold text-gray-700">{ord.providerName}</td>
                                        <td className="py-3 px-4 font-black text-gray-950">
                                            ₦{Number(ord.totalAmount).toLocaleString("en-NG")}
                                        </td>
                                        <td className="py-3 px-4 font-mono font-bold text-amber-700">
                                            {ord.deliveryPin ? ord.deliveryPin : "Buyer only"}
                                        </td>
                                        <td className="py-3 px-4">
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${
                                                    ord.paymentStatus === "escrow_released"
                                                        ? "bg-emerald-100 text-emerald-800"
                                                        : ord.paymentStatus === "refunded"
                                                        ? "bg-blue-100 text-blue-800"
                                                        : "bg-amber-100 text-amber-900"
                                                }`}
                                            >
                                                {ord.paymentStatus.replace("_", " ")}
                                            </span>
                                        </td>
                                        <td className="py-3 px-4">
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${
                                                    ord.deliveryStatus === "completed"
                                                        ? "bg-emerald-100 text-emerald-800"
                                                        : ord.deliveryStatus === "disputed"
                                                        ? "bg-rose-100 text-rose-800"
                                                        : "bg-slate-100 text-gray-700"
                                                }`}
                                            >
                                                {ord.deliveryStatus.replace("_", " ")}
                                            </span>
                                        </td>
                                        <td className="py-3 px-4 text-right">
                                            {ord.paymentStatus === "escrow_held" ? (
                                                <div className="flex items-center justify-end gap-1.5">
                                                    <button
                                                        onClick={() => handleAdminReleaseEscrow(ord)}
                                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] cursor-pointer"
                                                        title="Release escrow to provider"
                                                    >
                                                        Release to Seller
                                                    </button>
                                                    <button
                                                        onClick={() => handleAdminRefundEscrow(ord)}
                                                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] cursor-pointer"
                                                        title="Refund escrow to buyer"
                                                    >
                                                        Refund Buyer
                                                    </button>
                                                </div>
                                            ) : ord.paymentStatus === "escrow_released" ? (
                                                <button
                                                    onClick={() => handleAdminRefundDelivered(ord)}
                                                    className="px-2.5 py-1 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 font-bold text-[10px] cursor-pointer"
                                                    title="Refund the buyer and take back the seller's payout and any commission"
                                                >
                                                    Refund after delivery
                                                </button>
                                            ) : (
                                                <span className="text-[10px] text-gray-400 italic">Settled</span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* TAB 3: CATEGORIES & DEPARTMENTS MANAGEMENT */}
            {activeTab === "categories" && (
                <div className="space-y-6">
                    {/* Header Action Bar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-3xl border border-gray-200 shadow-xs">
                        <div>
                            <h3 className="text-base font-black text-gray-950 flex items-center gap-2">
                                <Layers className="w-5 h-5 text-amber-500" />
                                <span>Marketplace Category Taxonomy</span>
                            </h3>
                            <p className="text-xs text-gray-500 mt-0.5">
                                Add, edit, reorder, or retire product departments and nested trade subcategories.
                            </p>
                        </div>

                        <div className="flex items-center gap-2.5">
                            <div className="relative">
                                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                    type="text"
                                    value={categorySearchTerm}
                                    onChange={(e) => setCategorySearchTerm(e.target.value)}
                                    placeholder="Search categories..."
                                    className="pl-8 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 w-48 sm:w-56"
                                />
                            </div>

                            <button
                                onClick={handleOpenCreateCategory}
                                className="px-4 py-2 rounded-xl bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0 transition-all"
                            >
                                <Plus className="w-4 h-4" />
                                <span>Add Department</span>
                            </button>
                        </div>
                    </div>

                    {/* Stats pills */}
                    <div className="flex items-center gap-2 flex-wrap text-xs">
                        <span className="px-3 py-1 rounded-xl bg-white border border-slate-200 font-bold text-gray-700 shadow-2xs">
                            Total Departments: <strong className="text-gray-950 font-black">{categories.length}</strong>
                        </span>
                        <span className="px-3 py-1 rounded-xl bg-emerald-50 border border-emerald-200 font-bold text-emerald-800">
                            Active: <strong className="font-black">{categories.filter((c) => c.isActive !== false).length}</strong>
                        </span>
                        <span className="px-3 py-1 rounded-xl bg-slate-100 border border-slate-200 font-bold text-gray-600">
                            Total Subcategories: <strong className="font-black">{categories.reduce((acc, c) => acc + (c.subcategories?.length || 0), 0)}</strong>
                        </span>
                    </div>

                    {/* Categories Grid */}
                    {filteredCategories.length === 0 ? (
                        <div className="p-12 text-center bg-white rounded-3xl border border-gray-200 shadow-xs space-y-3">
                            <Layers className="w-12 h-12 text-gray-300 mx-auto" />
                            <h3 className="font-bold text-gray-900 text-sm">No departments found</h3>
                            <p className="text-xs text-gray-500 max-w-sm mx-auto">
                                {categorySearchTerm
                                    ? `No categories match "${categorySearchTerm}". Try a different keyword.`
                                    : "Get started by adding your first product department."}
                            </p>
                            <button
                                onClick={handleOpenCreateCategory}
                                className="px-4 py-2 rounded-xl bg-[#FFDB58] text-gray-950 font-black text-xs"
                            >
                                Add First Department
                            </button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {filteredCategories.map((c) => {
                                const foundIconObj = PRESET_ICONS.find((p) => p.name === c.icon);
                                const IconComp = foundIconObj ? foundIconObj.icon : Tag;
                                const isCategoryActive = c.isActive !== false;
                                const assignedCount = products.filter((p) => p.categoryId === c.id).length;

                                return (
                                    <div
                                        key={c.id}
                                        className={`p-5 rounded-3xl bg-white border transition-all flex flex-col justify-between space-y-4 shadow-xs hover:border-amber-400 ${
                                            isCategoryActive ? "border-slate-200" : "border-slate-200/60 opacity-75 bg-slate-50/50"
                                        }`}
                                    >
                                        <div className="space-y-3">
                                            {/* Top info */}
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-10 h-10 rounded-2xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-900 shrink-0">
                                                        <IconComp className="w-5 h-5 text-amber-700" />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <h4 className="font-black text-sm text-gray-950 truncate">
                                                            {c.name}
                                                        </h4>
                                                        <span className="text-[10px] font-mono text-gray-400 block truncate">
                                                            {c.slug}
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                            isCategoryActive
                                                                ? "bg-emerald-100 text-emerald-800"
                                                                : "bg-gray-100 text-gray-500"
                                                        }`}
                                                    >
                                                        {isCategoryActive ? "Active" : "Disabled"}
                                                    </span>
                                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-gray-500">
                                                        #{c.order || 1}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Description */}
                                            <p className="text-xs text-gray-600 line-clamp-2">
                                                {c.description || <span className="italic text-gray-400">No description provided</span>}
                                            </p>

                                            {/* Products count */}
                                            <div className="flex items-center gap-1.5 text-[11px] text-gray-500 font-semibold">
                                                <Package className="w-3.5 h-3.5 text-amber-600" />
                                                <span>{assignedCount} product{assignedCount === 1 ? "" : "s"} listed</span>
                                            </div>

                                            {/* Subcategories */}
                                            <div className="space-y-1.5 pt-1 border-t border-slate-100">
                                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">
                                                    Subcategories ({c.subcategories?.length || 0})
                                                </span>
                                                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                                                    {c.subcategories && c.subcategories.length > 0 ? (
                                                        c.subcategories.map((sub) => (
                                                            <span
                                                                key={sub.id}
                                                                className="px-2 py-0.5 rounded-lg bg-slate-100 text-[10px] text-gray-700 font-semibold border border-slate-200/60"
                                                            >
                                                                {sub.name}
                                                            </span>
                                                        ))
                                                    ) : (
                                                        <span className="text-[10px] text-gray-400 italic">No subcategories</span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Card Actions */}
                                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                                            <button
                                                onClick={() => handleToggleCategoryActive(c)}
                                                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                                                    isCategoryActive
                                                        ? "text-gray-600 hover:bg-slate-100"
                                                        : "text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                                                }`}
                                                title={isCategoryActive ? "Disable category" : "Activate category"}
                                            >
                                                {isCategoryActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                                <span>{isCategoryActive ? "Disable" : "Activate"}</span>
                                            </button>

                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    onClick={() => handleOpenEditCategory(c)}
                                                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-gray-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                                                >
                                                    <Pencil className="w-3 h-3 text-gray-600" />
                                                    <span>Edit</span>
                                                </button>
                                                <button
                                                    onClick={() => handleDeleteCategory(c)}
                                                    className="p-1.5 rounded-xl hover:bg-rose-50 text-gray-400 hover:text-rose-600 transition-colors cursor-pointer"
                                                    title="Delete department"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Category Add/Edit Modal */}
            <CategoryModal
                isOpen={isCategoryModalOpen}
                onClose={() => setIsCategoryModalOpen(false)}
                category={editingCategory}
                onSave={handleSaveCategory}
            />
        </div>
    );
}
