import React, { useState, useEffect } from "react";
import {
    X,
    Plus,
    Trash2,
    Check,
    Wrench,
    Cpu,
    Sparkles,
    SprayCan,
    Utensils,
    Car,
    Hammer,
    ShoppingBag,
    Zap,
    Package,
    Shield,
    Tag,
    Laptop,
    Scissors,
    Paintbrush,
    Layers,
    Loader2,
} from "lucide-react";
import toast from "react-hot-toast";

// Available preset icons
export const PRESET_ICONS = [
    { name: "Wrench", icon: Wrench, label: "Tools" },
    { name: "Cpu", icon: Cpu, label: "Electronics" },
    { name: "Sparkles", icon: Sparkles, label: "Beauty" },
    { name: "SprayCan", icon: SprayCan, label: "Cleaning" },
    { name: "Utensils", icon: Utensils, label: "Kitchen" },
    { name: "Car", icon: Car, label: "Automotive" },
    { name: "Hammer", icon: Hammer, label: "Construction" },
    { name: "ShoppingBag", icon: ShoppingBag, label: "Retail" },
    { name: "Zap", icon: Zap, label: "Electrical" },
    { name: "Package", icon: Package, label: "Logistics" },
    { name: "Shield", icon: Shield, label: "Security" },
    { name: "Tag", icon: Tag, label: "General" },
    { name: "Laptop", icon: Laptop, label: "Computers" },
    { name: "Scissors", icon: Scissors, label: "Salon" },
    { name: "Paintbrush", icon: Paintbrush, label: "Decor" },
];

export default function CategoryModal({ isOpen, onClose, category, onSave }) {
    const isEditing = Boolean(category && category.id);

    const [name, setName] = useState("");
    const [slug, setSlug] = useState("");
    const [icon, setIcon] = useState("Tag");
    const [description, setDescription] = useState("");
    const [order, setOrder] = useState(1);
    const [isActive, setIsActive] = useState(true);
    const [subcategories, setSubcategories] = useState([]);

    const [newSubcatName, setNewSubcatName] = useState("");
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        if (category) {
            setName(category.name || "");
            setSlug(category.slug || "");
            setIcon(category.icon || "Tag");
            setDescription(category.description || "");
            setOrder(category.order || 1);
            setIsActive(category.isActive !== false);
            setSubcategories(
                Array.isArray(category.subcategories)
                    ? category.subcategories.map((s) => ({ ...s }))
                    : []
            );
        } else {
            setName("");
            setSlug("");
            setIcon("Wrench");
            setDescription("");
            setOrder(1);
            setIsActive(true);
            setSubcategories([]);
        }
        setNewSubcatName("");
    }, [category, isOpen]);

    if (!isOpen) return null;

    const handleNameChange = (val) => {
        setName(val);
        if (!isEditing) {
            const autoSlug = val
                .toLowerCase()
                .trim()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-+|-+$/g, "");
            setSlug(autoSlug);
        }
    };

    const handleAddSubcategory = () => {
        if (!newSubcatName.trim()) {
            toast.error("Please enter a subcategory name");
            return;
        }
        const subSlug = newSubcatName
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
        const subId = `sub_${subSlug.replace(/-/g, "_")}`;

        if (subcategories.some((s) => s.id === subId || s.name.toLowerCase() === newSubcatName.trim().toLowerCase())) {
            toast.error("A subcategory with this name already exists");
            return;
        }

        setSubcategories((prev) => [
            ...prev,
            { id: subId, name: newSubcatName.trim(), slug: subSlug },
        ]);
        setNewSubcatName("");
    };

    const handleRemoveSubcategory = (subId) => {
        setSubcategories((prev) => prev.filter((s) => s.id !== subId));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!name.trim()) {
            toast.error("Category name is required");
            return;
        }

        const finalSlug = slug.trim() || name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-");
        const categoryId = isEditing
            ? category.id
            : `cat_${finalSlug.replace(/-/g, "_")}`;

        const payload = {
            id: categoryId,
            name: name.trim(),
            slug: finalSlug,
            icon: icon || "Tag",
            description: description.trim(),
            order: Number(order) || 1,
            isActive: Boolean(isActive),
            subcategories: subcategories,
        };

        setIsSaving(true);
        try {
            await onSave(payload);
            toast.success(isEditing ? "Category updated successfully!" : "Category created successfully!");
            onClose();
        } catch (error) {
            console.error("Error saving category:", error);
            toast.error(error.message || "Failed to save category");
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
            <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[90vh]">
                {/* Modal Header */}
                <div className="shrink-0 px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                    <div>
                        <h3 className="text-base font-black text-gray-950">
                            {isEditing ? "Edit Marketplace Department" : "Add New Marketplace Department"}
                        </h3>
                        <p className="text-xs text-gray-500">
                            Configure category details, visual icon, display ordering, and nested subcategories.
                        </p>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-1.5 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Form Content */}
                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
                    {/* Basic Info */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-gray-700">Department Name *</label>
                            <input
                                type="text"
                                required
                                value={name}
                                onChange={(e) => handleNameChange(e.target.value)}
                                placeholder="e.g. Tools & Hardware"
                                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-2 focus:ring-amber-400/30 focus:border-amber-400 font-medium"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-gray-700">Slug / URL Key *</label>
                            <input
                                type="text"
                                required
                                value={slug}
                                onChange={(e) => setSlug(e.target.value)}
                                placeholder="e.g. tools-hardware"
                                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-2 focus:ring-amber-400/30 focus:border-amber-400 font-mono text-[11px]"
                            />
                        </div>
                    </div>

                    {/* Description */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-gray-700">Description</label>
                        <textarea
                            rows={2}
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="Brief description of products found in this category..."
                            className="w-full px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-2 focus:ring-amber-400/30 focus:border-amber-400"
                        />
                    </div>

                    {/* Visual Icon Picker */}
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-gray-700">Department Icon</label>
                        <div className="grid grid-cols-5 sm:grid-cols-8 gap-2">
                            {PRESET_ICONS.map((item) => {
                                const IconComponent = item.icon;
                                const isSelected = icon === item.name;
                                return (
                                    <button
                                        type="button"
                                        key={item.name}
                                        onClick={() => setIcon(item.name)}
                                        className={`p-2.5 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                                            isSelected
                                                ? "bg-amber-400 text-gray-950 border-amber-500 font-black shadow-xs ring-2 ring-amber-400/40"
                                                : "bg-slate-50 border-slate-200 text-gray-600 hover:border-amber-300 hover:bg-amber-50/50"
                                        }`}
                                    >
                                        <IconComponent className="w-4 h-4" />
                                        <span className="text-[9px] truncate max-w-full font-semibold">{item.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Order and Active status */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-gray-700">Display Sort Order</label>
                            <input
                                type="number"
                                min={1}
                                value={order}
                                onChange={(e) => setOrder(Number(e.target.value))}
                                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-2 focus:ring-amber-400/30 font-bold"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-gray-700">Status</label>
                            <button
                                type="button"
                                onClick={() => setIsActive(!isActive)}
                                className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-between border transition-all cursor-pointer ${
                                    isActive
                                        ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                                        : "bg-slate-100 text-gray-500 border-slate-300"
                                }`}
                            >
                                <span>{isActive ? "Active (Visible in Marketplace)" : "Disabled (Hidden from Storefront)"}</span>
                                <span className={`w-2.5 h-2.5 rounded-full ${isActive ? "bg-emerald-500" : "bg-gray-400"}`} />
                            </button>
                        </div>
                    </div>

                    {/* Nested Subcategories Manager */}
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-gray-900">
                                Subcategories ({subcategories.length})
                            </label>
                            <span className="text-[11px] text-gray-400">Products can be tagged with these subcategories</span>
                        </div>

                        {/* Existing Subcategories */}
                        <div className="flex flex-wrap gap-2 min-h-10 p-2.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                            {subcategories.length === 0 ? (
                                <span className="text-xs text-gray-400 italic py-1 px-1">
                                    No subcategories added yet. Use the field below to add some.
                                </span>
                            ) : (
                                subcategories.map((sub) => (
                                    <div
                                        key={sub.id}
                                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white border border-slate-200 text-xs font-bold text-gray-800 shadow-2xs"
                                    >
                                        <span>{sub.name}</span>
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveSubcategory(sub.id)}
                                            className="text-gray-400 hover:text-rose-600 transition-colors cursor-pointer"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Add Subcategory Input */}
                        <div className="flex items-center gap-2 pt-1">
                            <input
                                type="text"
                                value={newSubcatName}
                                onChange={(e) => setNewSubcatName(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        handleAddSubcategory();
                                    }
                                }}
                                placeholder="Add subcategory (e.g. Power Tools, Hand Tools)..."
                                className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 font-medium"
                            />
                            <button
                                type="button"
                                onClick={handleAddSubcategory}
                                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                            >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add</span>
                            </button>
                        </div>
                    </div>

                    {/* Modal Footer */}
                    <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-gray-600 hover:bg-slate-50 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isSaving}
                            className="px-5 py-2.5 rounded-xl bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs shadow-md shadow-amber-500/10 flex items-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                            {isSaving ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin text-gray-950" />
                                    <span>Saving Department...</span>
                                </>
                            ) : (
                                <>
                                    <Check className="w-4 h-4" />
                                    <span>{isEditing ? "Save Changes" : "Create Department"}</span>
                                </>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
