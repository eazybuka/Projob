import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
    doc,
    getDoc,
    setDoc,
    updateDoc,
    collection,
    query,
    where,
    getDocs,
    serverTimestamp,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { db, storage } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { saveStoreName, storeNameError, STORE_NAME_MAX } from "@/lib/store-name";
import { type Product, type ProductAttribute, type ProductCategory, type ProductVariant, type ProductCondition, type ShippingProfile, DEFAULT_PRODUCT_CATEGORIES, MAX_PRODUCT_ATTRIBUTES } from "@easybuka/shared";
import { OptionsEditor, SpecsEditor } from "@/components/marketplace/product-options-editor";
import { z } from "zod";
import { fetchProviderProfiles, useShippingReference } from "@/lib/shipping";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Store,
    ArrowLeft,
    UploadCloud,
    X,
    Plus,
    Trash2,
    CheckCircle2,
    ShieldCheck,
    Truck,
    MapPin,
    Tag,
} from "lucide-react";
import { toast } from "sonner";
import { compressImage } from "@/lib/compress-image";

const MAX_PRICE = 100_000_000;
// "" from an empty input means "not set"; anything else must parse as a number.
const optionalNumber = (s: string) => (s.trim() === "" ? undefined : Number(s));

/**
 * Every field on the product form. Built per render because the shipping
 * fee cap and whether a flat fee is needed depend on loaded data.
 */
function makeProductSchema(opts: { maxShippingFee: number; needsFlatFee: boolean }) {
    return z
        .object({
            title: z.string().trim().min(3, "Title must be at least 3 characters").max(120, "Title must be at most 120 characters"),
            brand: z.string().trim().max(60, "Brand must be at most 60 characters"),
            categoryId: z.string().min(1, "Choose a department"),
            subcategoryId: z.string(),
            condition: z.enum(["new", "refurbished", "used_like_new", "used_good", "used_fair"]),
            price: z.number({ error: "Enter a price" }).positive("Price must be more than ₦0").max(MAX_PRICE, "Price is too high"),
            compareAtPrice: z.number({ error: "Compare price must be a number" }).positive("Compare price must be more than ₦0").max(MAX_PRICE).optional(),
            stock: z.number({ error: "Enter the stock" }).int("Stock must be a whole number").min(0, "Stock can't be negative").max(1_000_000),
            lowStockThreshold: z.number({ error: "Low stock alert must be a number" }).int("Whole number only").min(0, "Can't be negative").max(1_000_000).optional(),
            description: z.string().trim().min(10, "Description must be at least 10 characters").max(5000, "Description must be at most 5,000 characters"),
            tags: z.array(z.string().max(30, "Each tag must be at most 30 characters")).max(20, "At most 20 tags"),
            images: z.array(z.url("Each image must be a valid link")).max(20, "At most 20 photos"),
            hasVariants: z.boolean(),
            variants: z.array(z.object({
                title: z.string().trim().min(1, "Each option needs a name").max(60, "Option names must be at most 60 characters"),
                price: z.number({ error: "Each option needs a price" }).positive("Option price must be more than ₦0").max(MAX_PRICE),
                stock: z.number({ error: "Each option needs a stock" }).int("Option stock must be a whole number").min(0, "Option stock can't be negative"),
            })),
            // Specifications table on the product page (spec 0009).
            attributes: z.array(z.object({
                name: z.string().trim().min(1, "Each specification needs a name").max(40, "Specification names must be at most 40 characters"),
                value: z.string().trim().min(1, "Each specification needs a value").max(120, "Specification values must be at most 120 characters"),
            })).max(MAX_PRODUCT_ATTRIBUTES, `At most ${MAX_PRODUCT_ATTRIBUTES} specifications`),
            shippingProfileId: z.string(),
            freeShipping: z.boolean(),
            shippingFee: z.number({ error: "Enter the delivery fee" }).int("Whole naira only").min(0, "Fee can't be negative")
                .max(opts.maxShippingFee, `Fee can't be more than ₦${opts.maxShippingFee.toLocaleString("en-NG")}`).optional(),
            estimatedDeliveryDays: z.string().trim().max(60, "At most 60 characters"),
            pickupAvailable: z.boolean(),
            pickupAddress: z.string().trim().max(200, "Pickup address must be at most 200 characters"),
            status: z.enum(["active", "draft"]),
        })
        .superRefine((v, ctx) => {
            if (v.compareAtPrice !== undefined && v.compareAtPrice <= v.price) {
                ctx.addIssue({ code: "custom", path: ["compareAtPrice"], message: "Compare price must be higher than the price" });
            }
            if (v.hasVariants && v.variants.length === 0) {
                ctx.addIssue({ code: "custom", path: ["variants"], message: "Add at least one option or turn options off" });
            }
            if (opts.needsFlatFee && !v.freeShipping && v.shippingFee === undefined) {
                ctx.addIssue({ code: "custom", path: ["shippingFee"], message: "Enter the delivery fee" });
            }
            if (v.pickupAvailable && !v.pickupAddress) {
                ctx.addIssue({ code: "custom", path: ["pickupAddress"], message: "Enter the pickup address" });
            }
        });
}

function FieldError({ errors, name }: { errors: Record<string, string>; name: string }) {
    return errors[name] ? <p className="text-[11px] font-semibold text-red-600">{errors[name]}</p> : null;
}

export default function ProviderEditProductPage() {
    const { id } = useParams<{ id: string }>();
    const isNew = !id || id === "new";
    const navigate = useNavigate();
    const { user } = useAuth();

    const [categories, setCategories] = useState<ProductCategory[]>(DEFAULT_PRODUCT_CATEGORIES);
    const [loading, setLoading] = useState(!isNew);
    const [saving, setSaving] = useState(false);
    const [uploadingImage, setUploadingImage] = useState(false);

    // Form fields
    const [title, setTitle] = useState("");
    const [brand, setBrand] = useState("");
    const [categoryId, setCategoryId] = useState(DEFAULT_PRODUCT_CATEGORIES[0]?.id || "cat_tools_hardware");
    const [subcategoryId, setSubcategoryId] = useState(DEFAULT_PRODUCT_CATEGORIES[0]?.subcategories?.[0]?.id || "sub_power_tools");
    const [condition, setCondition] = useState<ProductCondition>("new");
    const [price, setPrice] = useState<string>("");
    const [compareAtPrice, setCompareAtPrice] = useState<string>("");
    const [stock, setStock] = useState<string>("10");
    const [lowStockThreshold, setLowStockThreshold] = useState<string>("3");
    const [description, setDescription] = useState("");
    const [tagsText, setTagsText] = useState("");
    const [images, setImages] = useState<string[]>([]);
    const [thumbnailUrl, setThumbnailUrl] = useState<string>("");

    // Variants
    const [hasVariants, setHasVariants] = useState(false);
    const [variants, setVariants] = useState<ProductVariant[]>([]);
    const [specs, setSpecs] = useState<ProductAttribute[]>([]);

    // Shipping & Delivery
    const [freeShipping, setFreeShipping] = useState(false);
    const [shippingFee, setShippingFee] = useState<string>("2500");
    const [estimatedDeliveryDays, setEstimatedDeliveryDays] = useState("1 - 3 business days");
    const [pickupAvailable, setPickupAvailable] = useState(true);
    // Returns window (spec 0009): off for things that can't be resold once opened (food, cosmetics).
    const [returnable, setReturnable] = useState(true);
    const [pickupAddress, setPickupAddress] = useState("");
    // "" = the provider's default delivery price list
    const [shippingProfileId, setShippingProfileId] = useState("");
    const [profiles, setProfiles] = useState<ShippingProfile[]>([]);
    const { regions, settings } = useShippingReference();

    // Store name: asked once, when the seller has never set one.
    const [needsStoreName, setNeedsStoreName] = useState(false);
    const [storeName, setStoreName] = useState("");

    // Status
    const [status, setStatus] = useState<"active" | "draft">("active");
    const [errors, setErrors] = useState<Record<string, string>>({});

    useEffect(() => {
        if (!user?.uid) return;
        fetchProviderProfiles(user.uid)
            .then(setProfiles)
            .catch((err) => console.error("Error loading shipping profiles:", err));
    }, [user?.uid]);

    useEffect(() => {
        if (!user?.uid) return;
        getDoc(doc(db, "users", user.uid))
            .then((snap) => {
                const data = snap.data() || {};
                if (!String(data.businessName || "").trim()) {
                    setNeedsStoreName(true);
                    const fullName = data.fullName || [data.firstName, data.lastName].filter(Boolean).join(" ");
                    setStoreName(fullName || data.name || data.displayName || "");
                }
            })
            .catch((err) => console.error("Error loading store name:", err));
    }, [user?.uid]);

    // Fetch categories from database (merging with defaults)
    useEffect(() => {
        const fetchCategories = async () => {
            try {
                const snap = await getDocs(collection(db, "product_categories"));
                if (!snap.empty) {
                    const list: ProductCategory[] = snap.docs.map((d) => ({
                        id: d.id,
                        ...(d.data() as Omit<ProductCategory, "id">),
                    }));
                    const activeList = list.filter((c) => c.isActive !== false);
                    if (activeList.length > 0) {
                        activeList.sort((a, b) => (a.order || 0) - (b.order || 0));
                        setCategories(activeList);
                    }
                }
            } catch (err) {
                console.error("Error fetching categories:", err);
            }
        };

        fetchCategories();
    }, []);

    // Fetch existing product if editing
    useEffect(() => {
        if (isNew || !id) return;

        const fetchProduct = async () => {
            try {
                const snap = await getDoc(doc(db, "products", id));
                if (snap.exists()) {
                    const data = snap.data() as Product;
                    setTitle(data.title || "");
                    setBrand(data.brand || "");
                    setCategoryId(data.categoryId || "");
                    setSubcategoryId(data.subcategoryId || "");
                    setCondition(data.condition || "new");
                    setPrice(String(data.price || ""));
                    setCompareAtPrice(data.compareAtPrice ? String(data.compareAtPrice) : "");
                    setStock(String(data.stock || 0));
                    setLowStockThreshold(String(data.lowStockThreshold || 3));
                    setDescription(data.description || "");
                    setTagsText((data.tags || []).join(", "));
                    setImages(data.images || []);
                    setThumbnailUrl(data.thumbnailUrl || (data.images && data.images[0]) || "");
                    setHasVariants(Boolean(data.hasVariants));
                    setVariants(data.variants || []);
                    setSpecs(Array.isArray(data.attributes) ? data.attributes : []);
                    setReturnable(data.returnable !== false);
                    if (data.shipping) {
                        setFreeShipping(Boolean(data.shipping.freeShipping));
                        setShippingFee(String(data.shipping.shippingFee || 0));
                        setEstimatedDeliveryDays(data.shipping.estimatedDeliveryDays || "1 - 3 business days");
                        setPickupAvailable(Boolean(data.shipping.pickupAvailable));
                        setPickupAddress(data.shipping.pickupAddress || "");
                        setShippingProfileId(data.shipping.profileId || "");
                    }
                    setStatus(data.status === "draft" ? "draft" : "active");
                } else {
                    toast.error("Product not found");
                    navigate("/marketplace/products");
                }
            } catch (err) {
                console.error("Error fetching product to edit:", err);
                toast.error("Failed to load product");
            } finally {
                setLoading(false);
            }
        };

        fetchProduct();
    }, [id, isNew]);

    // Handle Image File Upload to Firebase Storage
    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (!files || files.length === 0 || !user?.uid) return;

        setUploadingImage(true);
        try {
            const uploadedUrls: string[] = [];
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                const storageRef = ref(storage, `products/${user.uid}/${Date.now()}_${file.name}`);
                const snapshot = await uploadBytes(storageRef, await compressImage(file));
                const downloadUrl = await getDownloadURL(snapshot.ref);
                uploadedUrls.push(downloadUrl);
            }

            const nextImages = [...images, ...uploadedUrls];
            setImages(nextImages);
            if (!thumbnailUrl && nextImages.length > 0) {
                setThumbnailUrl(nextImages[0]);
            }
            toast.success(`${uploadedUrls.length} image(s) uploaded successfully!`);
        } catch (error: any) {
            console.error("Error uploading image:", error);
            toast.error(error.message || "Failed to upload image");
        } finally {
            setUploadingImage(false);
        }
    };

    // Add Image URL directly
    const handleAddImageUrl = () => {
        const url = window.prompt("Enter direct image URL (e.g. from Unsplash or CDN):");
        if (url && url.trim().startsWith("http")) {
            const next = [...images, url.trim()];
            setImages(next);
            if (!thumbnailUrl) setThumbnailUrl(url.trim());
        }
    };

    const handleRemoveImage = (indexToRemove: number) => {
        const next = images.filter((_, idx) => idx !== indexToRemove);
        setImages(next);
        if (thumbnailUrl === images[indexToRemove]) {
            setThumbnailUrl(next[0] || "");
        }
    };

    // Add Variant
    const handleAddVariant = () => {
        const newVar: ProductVariant = {
            id: `var_${Date.now()}`,
            title: `Option ${variants.length + 1}`,
            price: Number(price) || 0,
            stock: 5,
            attributes: {},
        };
        setVariants([...variants, newVar]);
        setHasVariants(true);
    };

    const handleUpdateVariant = (idx: number, field: keyof ProductVariant, val: any) => {
        const updated = [...variants];
        updated[idx] = { ...updated[idx], [field]: val };
        setVariants(updated);
    };

    const handleRemoveVariant = (idx: number) => {
        const updated = variants.filter((_, i) => i !== idx);
        setVariants(updated);
        if (updated.length === 0) setHasVariants(false);
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user?.uid) {
            toast.error("Please login to save products");
            return;
        }

        const schema = makeProductSchema({ maxShippingFee: settings.maxShippingFee, needsFlatFee: profiles.length === 0 });
        const parsed = schema.safeParse({
            title,
            brand,
            categoryId,
            subcategoryId,
            condition,
            price: optionalNumber(price),
            compareAtPrice: optionalNumber(compareAtPrice),
            stock: optionalNumber(stock),
            lowStockThreshold: optionalNumber(lowStockThreshold),
            description,
            tags: tagsText.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean),
            images,
            hasVariants,
            variants: hasVariants ? variants.map((v) => ({ title: v.title, price: Number(v.price), stock: Number(v.stock) })) : [],
            // Rows left completely empty are dropped; half-filled ones are reported.
            attributes: specs.filter((r) => r.name.trim() || r.value.trim()).map((r) => ({ name: r.name.trim(), value: r.value.trim() })),
            shippingProfileId,
            freeShipping,
            shippingFee: profiles.length === 0 && !freeShipping ? optionalNumber(shippingFee) : undefined,
            estimatedDeliveryDays,
            pickupAvailable,
            pickupAddress,
            status,
        });
        const storeNameProblem = needsStoreName ? storeNameError(storeName) : null;
        if (!parsed.success || storeNameProblem) {
            const next: Record<string, string> = {};
            if (storeNameProblem) next.storeName = storeNameProblem;
            for (const issue of parsed.error?.issues ?? []) {
                // Option and specification rows each share one message slot; the first problem is enough.
                const key = issue.path[0] === "variants" || issue.path[0] === "attributes" ? String(issue.path[0]) : issue.path.join(".");
                if (!next[key]) next[key] = issue.message;
            }
            setErrors(next);
            toast.error(storeNameProblem || parsed.error?.issues[0]?.message || "Please check the form");
            return;
        }
        setErrors({});
        const v = parsed.data;
        if (!v) return;

        setSaving(true);

        try {
            // Find category name
            const selCategory = categories.find((c) => c.id === categoryId);
            const categoryName = selCategory ? selCategory.name : "Hardware & Tools";

            // Find subcategory name
            const selSubcat = selCategory?.subcategories?.find((s) => s.id === subcategoryId);
            const subcategoryName = selSubcat ? selSubcat.name : "";

            const numStock = v.stock;

            // Where the product ships from: the chosen (or default) price list's origin.
            const profile = profiles.find((p) => p.id === v.shippingProfileId) || profiles.find((p) => p.isDefault) || profiles[0];
            const originRegion = regions.find((r) => r.code === profile?.origin?.stateCode);
            const originCity = originRegion?.cities.find((c) => c.id === profile?.origin?.cityId);

            const docId = isNew ? doc(collection(db, "products")).id : id;

            // A first-time seller's store name also renames their older listings.
            if (needsStoreName) {
                await saveStoreName(user.uid, storeName);
                setNeedsStoreName(false);
            }

            // Fetch provider details for accurate denormalization
            const userDoc = await getDoc(doc(db, "users", user.uid));
            const uData = userDoc.exists() ? userDoc.data() : {};
            const providerName = String(uData.businessName || uData.fullName || uData.displayName || storeName).trim();
            const providerPhone = uData.phoneNumber || uData.phone || "";
            const providerEmail = user.email || "";
            const providerProfileImage = uData.profileImage || uData.photoURL || "";

            const productPayload = {
                providerId: user.uid,
                providerName,
                providerPhone,
                providerEmail,
                providerProfileImage,
                // Only an admin-verified seller gets the badge (enforced by firestore.rules).
                providerVerified: uData.verified === true,
                title: v.title,
                slug: v.title
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-"),
                brand: v.brand,
                categoryId: v.categoryId,
                categoryName,
                subcategoryId: v.subcategoryId || null,
                subcategoryName: subcategoryName || null,
                condition: v.condition,
                price: v.price,
                // null, not undefined: this Firestore client rejects undefined values.
                compareAtPrice: v.compareAtPrice ?? null,
                stock: numStock,
                lowStockThreshold: v.lowStockThreshold ?? 3,
                description: v.description,
                tags: v.tags,
                images: v.images,
                thumbnailUrl: thumbnailUrl || v.images[0] || "",
                hasVariants: v.hasVariants,
                variants: v.hasVariants ?
                    variants.map((variant, i) => {
                        // This Firestore client rejects undefined, so an option without a photo has no imageUrl key.
                        const { imageUrl, ...rest } = variant;
                        return { ...rest, title: v.variants[i].title, price: v.variants[i].price, stock: v.variants[i].stock, ...(imageUrl ? { imageUrl } : {}) };
                    }) :
                    [],
                attributes: v.attributes,
                returnable,
                shipping: {
                    profileId: v.shippingProfileId || null,
                    freeShipping: v.freeShipping,
                    // Only used while the provider has no delivery price list.
                    shippingFee: v.freeShipping ? 0 : v.shippingFee ?? (Number(shippingFee) || 0),
                    estimatedDeliveryDays: v.estimatedDeliveryDays,
                    pickupAvailable: v.pickupAvailable,
                    pickupAddress: v.pickupAddress,
                    nationwideDelivery: true,
                },
                location: {
                    state: originRegion?.name || uData.state || "",
                    city: originCity?.name || uData.city || "",
                    ...(originRegion ? { stateCode: originRegion.code } : {}),
                    address: v.pickupAddress || uData.address || "",
                },
                status: numStock === 0 ? "out_of_stock" : status,
                updatedAt: serverTimestamp(),
            };

            if (isNew) {
                // Only on create: an edit must not reset sales or reviews.
                (productPayload as any).soldCount = 0;
                (productPayload as any).rating = 0;
                (productPayload as any).reviewCount = 0;
                (productPayload as any).createdAt = serverTimestamp();
            }

            await setDoc(doc(db, "products", docId), productPayload, { merge: true });

            toast.success(isNew ? "Product listed successfully!" : "Product updated successfully!");
            navigate("/marketplace/products");
        } catch (error: any) {
            console.error("Error saving product:", error);
            toast.error(error.message || "Failed to save product");
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="w-full max-w-4xl mx-auto px-4 py-8 space-y-4">
                <div className="h-6 w-48 bg-slate-100 rounded animate-pulse" />
                <div className="h-96 bg-slate-100 rounded-3xl animate-pulse" />
            </div>
        );
    }

    return (
        <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <button
                    onClick={() => navigate("/marketplace/products")}
                    className="flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer"
                >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back to Products</span>
                </button>
                <Badge className={status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-gray-700"}>
                    {status.toUpperCase()}
                </Badge>
            </div>

            <div className="bg-white p-5 sm:p-7 rounded-3xl border border-slate-200 shadow-xs space-y-6">
                <div>
                    <h1 className="text-xl sm:text-2xl font-black text-gray-950 tracking-tight">
                        {isNew ? "Add New Marketplace Product" : "Edit Product Listing"}
                    </h1>
                    <p className="text-xs text-gray-500 mt-0.5">
                        Fill in specifications, upload clear photos, and set delivery terms for clients.
                    </p>
                </div>

                <form onSubmit={handleSave} noValidate className="space-y-6">
                    {needsStoreName && (
                        <div className="space-y-2 p-4 rounded-2xl bg-amber-50 border border-amber-200">
                            <h3 className="font-extrabold text-sm text-gray-950">Your store name *</h3>
                            <p className="text-[11px] text-gray-600">
                                Buyers see this on all your listings. You can change it later in Settings.
                            </p>
                            <input
                                type="text"
                                value={storeName}
                                maxLength={STORE_NAME_MAX}
                                onChange={(e) => setStoreName(e.target.value)}
                                placeholder="e.g. Ada's Beauty Supplies"
                                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 font-medium"
                            />
                            <FieldError errors={errors} name="storeName" />
                        </div>
                    )}

                    {/* SECTION 1: BASIC DETAILS */}
                    <div className="space-y-3">
                        <h3 className="font-extrabold text-sm text-gray-950 border-b border-slate-100 pb-2">
                            1. Product Identification
                        </h3>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Product Title *</label>
                            <input
                                type="text"
                                required
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="e.g. Bosch Professional 18V Cordless Hammer Drill Kit"
                                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 font-medium"
                            />
                            <FieldError errors={errors} name="title" />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div className="space-y-1">
                                <label className="text-xs font-bold text-gray-700">Brand / Manufacturer</label>
                                <input
                                    type="text"
                                    value={brand}
                                    onChange={(e) => setBrand(e.target.value)}
                                    placeholder="e.g. Bosch, Fluke, Mastercraft"
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                                />
                                <FieldError errors={errors} name="brand" />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-bold text-gray-700">Department *</label>
                                <select
                                    required
                                    value={categoryId}
                                    onChange={(e) => {
                                        const newCatId = e.target.value;
                                        setCategoryId(newCatId);
                                        const found = categories.find((c) => c.id === newCatId);
                                        setSubcategoryId(found?.subcategories?.[0]?.id || "");
                                    }}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden cursor-pointer"
                                >
                                    <option value="" disabled>-- Select Department --</option>
                                    {categories.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </select>
                                <FieldError errors={errors} name="categoryId" />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-bold text-gray-700">Category / Subcategory</label>
                                <select
                                    value={subcategoryId}
                                    onChange={(e) => setSubcategoryId(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden cursor-pointer"
                                >
                                    <option value="">General / All Items</option>
                                    {categories
                                        .find((c) => c.id === categoryId)
                                        ?.subcategories?.map((sub) => (
                                            <option key={sub.id} value={sub.id}>
                                                {sub.name}
                                            </option>
                                        ))}
                                </select>
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-bold text-gray-700">Condition *</label>
                                <select
                                    value={condition}
                                    onChange={(e) => setCondition(e.target.value as ProductCondition)}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden cursor-pointer"
                                >
                                    <option value="new">Brand New</option>
                                    <option value="refurbished">Refurbished</option>
                                    <option value="used_like_new">Used - Like New</option>
                                    <option value="used_good">Used - Good Condition</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* SECTION 2: PRICING & INVENTORY */}
                    <div className="space-y-3 pt-2">
                        <h3 className="font-extrabold text-sm text-gray-950 border-b border-slate-100 pb-2">
                            2. Pricing & Stock
                        </h3>
                        <p className="text-[11px] text-gray-500 -mt-1 mb-2">
                            EazyBuka keeps 5% of each sale (after any discount you fund). You receive the rest,
                            plus the shipping fee, 48 hours after the buyer confirms delivery.
                            {Number(price) > 0 && (
                                <> At this price you receive <strong>₦{(Number(price) - Math.round(Number(price) * 0.05)).toLocaleString("en-NG")}</strong> per item, before any promoter commission.</>
                            )}
                        </p>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div className="space-y-1">
                                <label className="text-xs font-bold text-gray-700">Price (₦) *</label>
                                <input
                                    type="number"
                                    required
                                    value={price}
                                    onChange={(e) => setPrice(e.target.value)}
                                    placeholder="e.g. 145000"
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 font-bold"
                                />
                                <FieldError errors={errors} name="price" />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-bold text-gray-700">Original / Compare Price (₦)</label>
                                <input
                                    type="number"
                                    value={compareAtPrice}
                                    onChange={(e) => setCompareAtPrice(e.target.value)}
                                    placeholder="e.g. 175000"
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                                />
                                <FieldError errors={errors} name="compareAtPrice" />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-bold text-gray-700">Stock Units *</label>
                                <input
                                    type="number"
                                    required
                                    value={stock}
                                    onChange={(e) => setStock(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                                />
                                <FieldError errors={errors} name="stock" />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-bold text-gray-700">Low Stock Alert</label>
                                <input
                                    type="number"
                                    value={lowStockThreshold}
                                    onChange={(e) => setLowStockThreshold(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                                />
                                <FieldError errors={errors} name="lowStockThreshold" />
                            </div>
                        </div>

                        <OptionsEditor
                            enabled={hasVariants}
                            variants={variants}
                            images={images}
                            onToggle={setHasVariants}
                            onAdd={handleAddVariant}
                            onChange={handleUpdateVariant}
                            onRemove={handleRemoveVariant}
                        />
                    </div>

                    {/* SECTION 3: PRODUCT IMAGES */}
                    <div className="space-y-3 pt-2">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                            <h3 className="font-extrabold text-sm text-gray-950">
                                3. Photos & Media ({images.length})
                            </h3>
                            <button
                                type="button"
                                onClick={handleAddImageUrl}
                                className="text-xs font-bold text-amber-700 hover:text-amber-800 cursor-pointer"
                            >
                                + Add Image by URL
                            </button>
                        </div>

                        <FieldError errors={errors} name="images" />
                        {/* Dropzone */}
                        <div className="p-5 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 text-center space-y-2">
                            <UploadCloud className="w-8 h-8 text-amber-600 mx-auto" />
                            <div className="space-y-1">
                                <p className="text-xs font-bold text-gray-800">
                                    Upload product photos
                                </p>
                                <p className="text-[11px] text-gray-500">
                                    PNG, JPG, or WEBP up to 5MB each. High resolution increases sales.
                                </p>
                            </div>
                            <input
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={handleImageUpload}
                                disabled={uploadingImage}
                                className="hidden"
                                id="product-image-upload"
                            />
                            <label
                                htmlFor="product-image-upload"
                                className="inline-block px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-gray-700 hover:bg-slate-100 cursor-pointer shadow-2xs"
                            >
                                {uploadingImage ? "Uploading to Cloud..." : "Browse Files"}
                            </label>
                        </div>

                        {/* Image Grid */}
                        {images.length > 0 && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                                {images.map((url, idx) => (
                                    <div
                                        key={idx}
                                        className={`relative aspect-square rounded-2xl overflow-hidden border-2 group ${
                                            thumbnailUrl === url ? "border-amber-500 ring-2 ring-amber-400/30" : "border-slate-200"
                                        }`}
                                    >
                                        <img src={url} alt={`Preview ${idx + 1}`} className="w-full h-full object-cover" />
                                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setThumbnailUrl(url)}
                                                className="px-2 py-1 bg-amber-400 text-gray-950 font-bold text-[10px] rounded-lg shadow-xs"
                                            >
                                                Set Primary
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveImage(idx)}
                                                className="p-1 bg-red-600 text-white rounded-lg shadow-xs"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                        {thumbnailUrl === url && (
                                            <Badge className="absolute top-1.5 left-1.5 bg-amber-500 text-gray-950 text-[9px] font-black">
                                                Primary
                                            </Badge>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* SECTION 4: DESCRIPTION & TAGS */}
                    <div className="space-y-3 pt-2">
                        <h3 className="font-extrabold text-sm text-gray-950 border-b border-slate-100 pb-2">
                            4. Description & Search Tags
                        </h3>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Detailed Description *</label>
                            <textarea
                                required
                                rows={4}
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="Describe condition, specifications, components included in package, warranty, and tips..."
                                className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400 leading-relaxed"
                            />
                            <FieldError errors={errors} name="description" />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Search Keywords / Tags</label>
                            <input
                                type="text"
                                value={tagsText}
                                onChange={(e) => setTagsText(e.target.value)}
                                placeholder="e.g. drill, cordless, bosch, powertools, 18v (comma separated)"
                                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400"
                            />
                            <FieldError errors={errors} name="tags" />
                        </div>

                        <SpecsEditor rows={specs} onChange={setSpecs} />
                        <FieldError errors={errors} name="attributes" />
                    </div>

                    {/* SECTION 5: DELIVERY & PICKUP SETTINGS */}
                    <div className="space-y-3 pt-2">
                        <h3 className="font-extrabold text-sm text-gray-950 border-b border-slate-100 pb-2">
                            5. Delivery & In-Store Pickup
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-gray-900">
                                    <input
                                        type="checkbox"
                                        checked={freeShipping}
                                        onChange={(e) => setFreeShipping(e.target.checked)}
                                        className="accent-amber-500 rounded"
                                    />
                                    <span>Offer Free Delivery</span>
                                </label>

                                {!freeShipping && profiles.length > 0 && (
                                    <div className="space-y-1 pt-1">
                                        <label className="text-[11px] font-bold text-gray-600">Delivery price list</label>
                                        <select
                                            value={shippingProfileId}
                                            onChange={(e) => setShippingProfileId(e.target.value)}
                                            className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs cursor-pointer"
                                        >
                                            <option value="">
                                                Default ({profiles.find((p) => p.isDefault)?.name || profiles[0].name})
                                            </option>
                                            {profiles.filter((p) => !p.isDefault).map((p) => (
                                                <option key={p.id} value={p.id}>{p.name}</option>
                                            ))}
                                        </select>
                                        <p className="text-[11px] text-gray-500">
                                            Buyers pay by where they are.{" "}
                                            <button type="button" onClick={() => navigate("/marketplace/shipping")} className="font-bold text-amber-700 cursor-pointer">
                                                Edit delivery prices
                                            </button>
                                        </p>
                                    </div>
                                )}

                                {!freeShipping && profiles.length === 0 && (
                                    <div className="space-y-1 pt-1">
                                        <label className="text-[11px] font-bold text-gray-600">Standard Shipping Fee (₦)</label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={shippingFee}
                                            onChange={(e) => setShippingFee(e.target.value)}
                                            className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
                                        />
                                        <FieldError errors={errors} name="shippingFee" />
                                        <p className="text-[11px] text-gray-500">
                                            Same fee everywhere in Nigeria.{" "}
                                            <button type="button" onClick={() => navigate("/marketplace/shipping")} className="font-bold text-amber-700 cursor-pointer">
                                                Set prices by location
                                            </button>
                                        </p>
                                    </div>
                                )}
                            </div>

                            <div className="space-y-2 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-gray-900">
                                    <input
                                        type="checkbox"
                                        checked={returnable}
                                        onChange={(e) => setReturnable(e.target.checked)}
                                        className="accent-amber-500 rounded"
                                    />
                                    <span>Buyers can return it if they change their mind</span>
                                </label>
                                <p className="text-[11px] text-gray-500 pl-6">
                                    Turn off for things that can't be sold again once opened, like food or cosmetics. Buyers can always return
                                    an item that's faulty, wrong or not as described.
                                </p>
                            </div>

                            <div className="space-y-2 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-gray-900">
                                    <input
                                        type="checkbox"
                                        checked={pickupAvailable}
                                        onChange={(e) => setPickupAvailable(e.target.checked)}
                                        className="accent-amber-500 rounded"
                                    />
                                    <span>Local In-Store Pickup Available</span>
                                </label>

                                {pickupAvailable && (
                                    <div className="space-y-1 pt-1">
                                        <label className="text-[11px] font-bold text-gray-600">Store / Pickup Address</label>
                                        <input
                                            type="text"
                                            value={pickupAddress}
                                            onChange={(e) => setPickupAddress(e.target.value)}
                                            placeholder="Shop number, plaza name, street, city"
                                            className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
                                        />
                                        <FieldError errors={errors} name="pickupAddress" />
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    <FieldError errors={errors} name="variants" />

                    {/* STATUS & ACTIONS */}
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-slate-100">
                        <div className="flex items-center gap-3">
                            <label className="text-xs font-bold text-gray-700">Listing Status:</label>
                            <select
                                value={status}
                                onChange={(e) => setStatus(e.target.value as "active" | "draft")}
                                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-gray-900 cursor-pointer"
                            >
                                <option value="active">Active (Visible in Store)</option>
                                <option value="draft">Draft (Hidden)</option>
                            </select>
                        </div>

                        <div className="flex items-center gap-3 w-full sm:w-auto">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => navigate("/marketplace/products")}
                                className="flex-1 sm:flex-none text-xs rounded-xl"
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={saving || uploadingImage}
                                className="flex-1 sm:flex-none bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs px-6 py-2.5 rounded-xl shadow-xs cursor-pointer"
                            >
                                {saving ? "Saving..." : isNew ? "Publish Product" : "Save Changes"}
                            </Button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}
