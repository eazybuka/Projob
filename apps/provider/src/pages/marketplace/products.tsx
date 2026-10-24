import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
    collection,
    query,
    where,
    onSnapshot,
    doc,
    updateDoc,
    deleteDoc,
    serverTimestamp,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { type Product } from "@easybuka/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
} from "@/components/ui/dialog";
import {
    Plus,
    Search,
    Package,
    Store,
    Edit,
    Trash2,
    Eye,
    TrendingUp,
    AlertTriangle,
    CheckCircle2,
    Truck,
    MapPin,
    Megaphone,
    Flame,
    Filter,
    SlidersHorizontal,
    Save,
} from "lucide-react";
import { toast } from "sonner";

export default function ProviderProductsPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const [products, setProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState<string>("all");

    // Quick edit modal state
    const [editingProduct, setEditingProduct] = useState<Product | null>(null);
    const [editPrice, setEditPrice] = useState<string>("");
    const [editCompareAtPrice, setEditCompareAtPrice] = useState<string>("");
    const [editStock, setEditStock] = useState<string>("");
    const [savingQuickEdit, setSavingQuickEdit] = useState(false);

    useEffect(() => {
        if (!user?.uid) {
            setProducts([]);
            setLoading(false);
            return;
        }

        const prodRef = collection(db, "products");
        const q = query(prodRef, where("providerId", "==", user.uid));

        const unsub = onSnapshot(
            q,
            (snap) => {
                const list: Product[] = snap.docs.map((d) => ({
                    id: d.id,
                    ...(d.data() as Omit<Product, "id">),
                }));
                setProducts(list);
                setLoading(false);
            },
            (error) => {
                console.error("ProviderProducts: error fetching products:", error);
                setLoading(false);
            }
        );

        return () => unsub();
    }, [user?.uid]);

    const handleToggleStatus = async (product: Product) => {
        const nextStatus = product.status === "active" ? "draft" : "active";
        try {
            await updateDoc(doc(db, "products", product.id), {
                status: nextStatus,
                updatedAt: serverTimestamp(),
            });
            toast.success(`Product listing set to ${nextStatus}`);
        } catch (error) {
            console.error("Error toggling product status:", error);
            toast.error("Failed to update status");
        }
    };

    const handleDeleteProduct = async (productId: string, title: string) => {
        if (!window.confirm(`Are you sure you want to permanently delete "${title}"?`)) {
            return;
        }
        try {
            await deleteDoc(doc(db, "products", productId));
            toast.success("Product deleted successfully");
        } catch (error) {
            console.error("Error deleting product:", error);
            toast.error("Failed to delete product");
        }
    };

    const handleOpenQuickEdit = (p: Product) => {
        setEditingProduct(p);
        setEditPrice(p.price !== undefined ? p.price.toString() : "");
        setEditCompareAtPrice(p.compareAtPrice !== undefined && p.compareAtPrice !== null ? p.compareAtPrice.toString() : "");
        setEditStock(p.stock !== undefined ? p.stock.toString() : "0");
    };

    const handleSaveQuickEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingProduct) return;

        const priceNum = parseFloat(editPrice);
        const stockNum = parseInt(editStock, 10);
        const compareNum = editCompareAtPrice.trim() !== "" ? parseFloat(editCompareAtPrice) : null;

        if (isNaN(priceNum) || priceNum < 0) {
            toast.error("Please enter a valid price");
            return;
        }

        if (isNaN(stockNum) || stockNum < 0) {
            toast.error("Please enter a valid stock quantity");
            return;
        }

        setSavingQuickEdit(true);
        try {
            const updatePayload: Record<string, any> = {
                price: priceNum,
                stock: stockNum,
                compareAtPrice: compareNum,
                updatedAt: serverTimestamp(),
            };

            // Auto-sync status if stock changed to/from 0
            if (stockNum === 0 && editingProduct.status === "active") {
                updatePayload.status = "out_of_stock";
            } else if (stockNum > 0 && editingProduct.status === "out_of_stock") {
                updatePayload.status = "active";
            }

            await updateDoc(doc(db, "products", editingProduct.id), updatePayload);
            toast.success(`Inventory & price updated for "${editingProduct.title}"`);
            setEditingProduct(null);
        } catch (error) {
            console.error("Error updating quick edit:", error);
            toast.error("Failed to update product");
        } finally {
            setSavingQuickEdit(false);
        }
    };

    // Filtered inventory
    const filteredProducts = products.filter((p) => {
        const matchesSearch =
            p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
            p.categoryName.toLowerCase().includes(searchQuery.toLowerCase()) ||
            (p.brand && p.brand.toLowerCase().includes(searchQuery.toLowerCase()));

        const matchesStatus =
            statusFilter === "all"
                ? true
                : statusFilter === "low_stock"
                ? p.stock <= (p.lowStockThreshold || 3)
                : p.status === statusFilter;

        return matchesSearch && matchesStatus;
    });

    // Overview Stats
    const totalProducts = products.length;
    const activeProducts = products.filter((p) => p.status === "active").length;
    const lowStockProducts = products.filter((p) => p.stock <= (p.lowStockThreshold || 3)).length;
    const totalUnitsSold = products.reduce((sum, p) => sum + (p.soldCount || 0), 0);

    return (
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-black text-gray-950 tracking-tight flex items-center gap-2.5">
                        <Store className="w-7 h-7 text-amber-600" />
                        <span>Marketplace Products & Inventory</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-gray-500 mt-1">
                        Showcase and sell your tools, parts, and equipment directly to EazyBuka clients.
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <Button
                        onClick={() => navigate("/marketplace/orders")}
                        variant="outline"
                        className="font-bold text-xs h-10 rounded-xl border-slate-200"
                    >
                        <Truck className="w-4 h-4 mr-1.5 text-amber-600" />
                        Customer Orders
                    </Button>

                    <Button
                        onClick={() => navigate("/marketplace/shipping")}
                        variant="outline"
                        className="font-bold text-xs h-10 rounded-xl border-slate-200"
                    >
                        <MapPin className="w-4 h-4 mr-1.5 text-amber-600" />
                        Delivery Prices
                    </Button>

                    <Button
                        onClick={() => navigate("/marketplace/promoters")}
                        variant="outline"
                        className="font-bold text-xs h-10 rounded-xl border-slate-200"
                    >
                        <Megaphone className="w-4 h-4 mr-1.5 text-amber-600" />
                        Promoters
                    </Button>

                    <Button
                        onClick={() => navigate("/marketplace/products/new")}
                        className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs h-10 rounded-xl shadow-xs cursor-pointer"
                    >
                        <Plus className="w-4 h-4 mr-1.5" />
                        Add New Product
                    </Button>
                </div>
            </div>

            {/* METRICS STAT CARDS */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-1">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                        Total Listings
                    </span>
                    <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-black text-gray-950">{totalProducts}</span>
                        <Package className="w-5 h-5 text-gray-400" />
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-1">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                        Active in Store
                    </span>
                    <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-black text-emerald-600">{activeProducts}</span>
                        <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-1">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                        Low Stock Alerts
                    </span>
                    <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-black text-amber-600">{lowStockProducts}</span>
                        <AlertTriangle className="w-5 h-5 text-amber-500" />
                    </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-1">
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                        Units Sold
                    </span>
                    <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-black text-blue-600">{totalUnitsSold}</span>
                        <TrendingUp className="w-5 h-5 text-blue-500" />
                    </div>
                </div>
            </div>

            {/* LOW STOCK RESTOCK ALERT BANNER */}
            {lowStockProducts > 0 && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                    <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center shrink-0 text-amber-700">
                            <AlertTriangle className="w-5 h-5" />
                        </div>
                        <div>
                            <h4 className="font-extrabold text-sm text-amber-950">
                                Action Required: {lowStockProducts} {lowStockProducts === 1 ? "Listing has" : "Listings have"} Low or Zero Stock
                            </h4>
                            <p className="text-xs text-amber-800 mt-0.5">
                                Items with 3 or fewer units risk running out during customer checkouts. Update inventory to avoid missed sales.
                            </p>
                        </div>
                    </div>
                    <Button
                        size="sm"
                        onClick={() => setStatusFilter(statusFilter === "low_stock" ? "all" : "low_stock")}
                        className="text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-xl shadow-xs shrink-0 cursor-pointer"
                    >
                        {statusFilter === "low_stock" ? "Show All Items" : `Filter ${lowStockProducts} Low Stock Items`}
                    </Button>
                </div>
            )}

            {/* SEARCH & FILTERS BAR */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search your inventory by title or brand..."
                        className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                    />
                </div>

                <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1 text-xs">
                        <Filter className="w-3.5 h-3.5 text-gray-400" />
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-700 focus:outline-hidden cursor-pointer"
                        >
                            <option value="all">All Statuses</option>
                            <option value="active">Active Only</option>
                            <option value="low_stock">⚠️ Low Stock ({lowStockProducts})</option>
                            <option value="draft">Draft Only</option>
                            <option value="out_of_stock">Out of Stock</option>
                        </select>
                    </div>
                </div>
            </div>

            {/* INVENTORY TABLE / CARDS */}
            {loading ? (
                <div className="p-8 text-center text-xs text-gray-500">Loading your store catalog...</div>
            ) : filteredProducts.length === 0 ? (
                <div className="p-12 text-center bg-white rounded-3xl border border-slate-200 shadow-xs space-y-4">
                    <Package className="w-14 h-14 text-gray-300 mx-auto" />
                    <h3 className="font-extrabold text-base text-gray-900">No products found</h3>
                    <p className="text-xs text-gray-500 max-w-sm mx-auto">
                        You have not added any products matching this search. Start listing items to showcase to clients.
                    </p>
                    <Button
                        onClick={() => navigate("/marketplace/products/new")}
                        className="bg-[#FFDB58] text-gray-950 font-bold text-xs rounded-xl"
                    >
                        <Plus className="w-4 h-4 mr-1" />
                        Create Your First Product
                    </Button>
                </div>
            ) : (
                <div className="rounded-3xl bg-white border border-slate-200 shadow-xs overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 border-b border-slate-200 font-extrabold text-gray-500 uppercase tracking-wider">
                                <tr>
                                    <th className="py-3.5 px-4">Product</th>
                                    <th className="py-3.5 px-4">Department</th>
                                    <th className="py-3.5 px-4">Price</th>
                                    <th className="py-3.5 px-4">Inventory</th>
                                    <th className="py-3.5 px-4">Status</th>
                                    <th className="py-3.5 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredProducts.map((p) => (
                                    <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                                        <td className="py-3.5 px-4">
                                            <div className="flex items-center gap-3">
                                                <img
                                                    src={p.thumbnailUrl || (p.images && p.images[0]) || "/placeholder-product.png"}
                                                    alt={p.title}
                                                    className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                                                />
                                                <div className="min-w-0">
                                                    <h4 className="font-bold text-gray-950 line-clamp-1 max-w-xs">
                                                        {p.title}
                                                    </h4>
                                                    <span className="text-[10px] text-gray-400">
                                                        {p.brand ? `${p.brand} • ` : ""}Condition: {p.condition}
                                                    </span>
                                                </div>
                                            </div>
                                        </td>

                                        <td className="py-3.5 px-4 font-semibold text-gray-700">
                                            {p.categoryName}
                                        </td>

                                        {/* Price with Quick Edit Trigger */}
                                        <td className="py-3.5 px-4">
                                            <button
                                                type="button"
                                                onClick={() => handleOpenQuickEdit(p)}
                                                className="group text-left hover:bg-amber-50/80 p-1.5 -m-1.5 rounded-lg transition-colors cursor-pointer"
                                                title="Click to quickly edit price or stock"
                                            >
                                                <div className="font-black text-gray-950 flex items-center gap-1">
                                                    <span>₦{Number(p.price).toLocaleString("en-NG")}</span>
                                                    <Edit className="w-2.5 h-2.5 text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                                                </div>
                                                {p.compareAtPrice && p.compareAtPrice > p.price && (
                                                    <span className="text-[10px] text-gray-400 line-through">
                                                        ₦{Number(p.compareAtPrice).toLocaleString("en-NG")}
                                                    </span>
                                                )}
                                            </button>
                                        </td>

                                        {/* Inventory with Quick Edit Trigger */}
                                        <td className="py-3.5 px-4">
                                            <button
                                                type="button"
                                                onClick={() => handleOpenQuickEdit(p)}
                                                className="group text-left hover:bg-amber-50/80 p-1.5 -m-1.5 rounded-lg transition-colors cursor-pointer"
                                                title="Click to quickly edit stock"
                                            >
                                                <div className="flex items-center gap-1.5 font-bold">
                                                    <span
                                                        className={
                                                            p.stock === 0
                                                                ? "text-rose-600"
                                                                : p.stock <= 3
                                                                ? "text-amber-600"
                                                                : "text-gray-900"
                                                        }
                                                    >
                                                        {p.stock} units
                                                    </span>
                                                    {p.stock <= 3 && p.stock > 0 && (
                                                        <Badge className="bg-amber-100 text-amber-900 text-[9px] px-1 py-0 border-amber-300">
                                                            Low
                                                        </Badge>
                                                    )}
                                                    <Edit className="w-2.5 h-2.5 text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                                                </div>
                                                <span className="text-[10px] text-gray-400">
                                                    {p.soldCount || 0} sold
                                                </span>
                                            </button>
                                        </td>

                                        <td className="py-3.5 px-4">
                                            <Badge
                                                className={`text-[10px] font-bold capitalize cursor-pointer ${
                                                    p.status === "active"
                                                        ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                                        : p.status === "out_of_stock"
                                                        ? "bg-gray-800 text-white"
                                                        : "bg-slate-100 text-gray-700"
                                                }`}
                                                onClick={() => handleToggleStatus(p)}
                                                title="Click to toggle status"
                                            >
                                                {p.status}
                                            </Badge>
                                        </td>

                                        <td className="py-3.5 px-4 text-right">
                                            <div className="flex items-center justify-end gap-1.5">
                                                {/* Quick stock & price edit */}
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => handleOpenQuickEdit(p)}
                                                    className="w-8 h-8 rounded-lg text-amber-600 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                                                    title="Quick Edit Stock & Price"
                                                >
                                                    <SlidersHorizontal className="w-3.5 h-3.5" />
                                                </Button>

                                                {/* Full Edit */}
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => navigate(`/marketplace/products/${p.id}/edit`)}
                                                    className="w-8 h-8 rounded-lg text-gray-500 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                                                    title="Edit Product Details"
                                                >
                                                    <Edit className="w-3.5 h-3.5" />
                                                </Button>

                                                {/* Delete */}
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => handleDeleteProduct(p.id, p.title)}
                                                    className="w-8 h-8 rounded-lg text-gray-500 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                                                    title="Delete Product"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </Button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* QUICK EDIT STOCK & PRICE DIALOG */}
            <Dialog open={!!editingProduct} onOpenChange={(open) => !open && setEditingProduct(null)}>
                <DialogContent className="max-w-md rounded-3xl p-6">
                    <DialogHeader>
                        <DialogTitle className="text-base font-black text-gray-950 flex items-center gap-2">
                            <SlidersHorizontal className="w-5 h-5 text-amber-600" />
                            Quick Edit Stock & Price
                        </DialogTitle>
                    </DialogHeader>

                    {editingProduct && (
                        <form onSubmit={handleSaveQuickEdit} className="space-y-4 mt-2">
                            {/* Product preview */}
                            <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
                                <img
                                    src={editingProduct.thumbnailUrl || (editingProduct.images && editingProduct.images[0]) || "/placeholder-product.png"}
                                    alt={editingProduct.title}
                                    className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                                />
                                <div className="min-w-0">
                                    <h4 className="font-bold text-xs text-gray-900 line-clamp-1">
                                        {editingProduct.title}
                                    </h4>
                                    <span className="text-[10px] text-gray-500">
                                        {editingProduct.categoryName} • Status: <strong className="capitalize">{editingProduct.status}</strong>
                                    </span>
                                </div>
                            </div>

                            {/* Inputs */}
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-gray-700">
                                        Selling Price (₦) *
                                    </Label>
                                    <Input
                                        type="number"
                                        min="0"
                                        step="100"
                                        value={editPrice}
                                        onChange={(e) => setEditPrice(e.target.value)}
                                        className="h-10 text-xs font-bold"
                                        required
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-gray-700">
                                        Compare Price (₦)
                                    </Label>
                                    <Input
                                        type="number"
                                        min="0"
                                        step="100"
                                        placeholder="Optional original"
                                        value={editCompareAtPrice}
                                        onChange={(e) => setEditCompareAtPrice(e.target.value)}
                                        className="h-10 text-xs"
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-xs font-bold text-gray-700">
                                    Available Inventory (Units) *
                                </Label>
                                <Input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={editStock}
                                    onChange={(e) => setEditStock(e.target.value)}
                                    className="h-10 text-xs font-bold"
                                    required
                                />
                                <p className="text-[10px] text-gray-400">
                                    Setting stock to 0 will automatically mark the product as out of stock.
                                </p>
                            </div>

                            <DialogFooter className="pt-2 gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => setEditingProduct(null)}
                                    className="rounded-xl text-xs font-bold h-10 border-slate-200"
                                    disabled={savingQuickEdit}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    type="submit"
                                    disabled={savingQuickEdit}
                                    className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs h-10 rounded-xl shadow-xs cursor-pointer"
                                >
                                    <Save className="w-3.5 h-3.5 mr-1.5" />
                                    {savingQuickEdit ? "Saving..." : "Save Changes"}
                                </Button>
                            </DialogFooter>
                        </form>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
