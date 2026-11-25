import type { ShippingQuoteSnapshot } from "./shipping-types.js";

export type ProductCondition = "new" | "refurbished" | "used_like_new" | "used_good" | "used_fair";
export type ProductStatus = "draft" | "active" | "out_of_stock" | "suspended" | "archived";

/** One row of a product's specifications table. */
export interface ProductAttribute {
    name: string;
    value: string;
}

/** The most specification rows a product may have. */
export const MAX_PRODUCT_ATTRIBUTES = 20;

export interface ProductVariant {
    id: string;
    sku?: string;
    title: string; // e.g. "XL / Black"
    price: number;
    compareAtPrice?: number;
    stock: number;
    attributes: Record<string, string>;
    imageUrl?: string;
}

export interface ProductShippingInfo {
    profileId?: string | null; // shipping_profiles id; null = the provider's default
    freeShipping: boolean;
    shippingFee: number; // legacy flat fee, read only for providers without a profile
    estimatedDeliveryDays: string;
    pickupAvailable: boolean;
    pickupAddress?: string;
    nationwideDelivery: boolean;
}

export interface ProductLocation {
    state: string;
    city: string;
    lga?: string;
    address?: string;
    coordinates?: { lat: number; lng: number };
}

/** A product's flash sale terms, copied from flash_sales/{id}. Times are Firestore Timestamps. */
export interface ProductFlashSale {
    id: string;
    salePrice: number;
    regularPrice: number;
    quantity: number;
    startsAt: { toMillis: () => number };
    endsAt: { toMillis: () => number };
}

export interface Product {
    id: string;
    providerId: string;
    providerName: string;
    providerPhone?: string;
    providerEmail?: string;
    providerProfileImage?: string;
    providerVerified: boolean;
    providerRating?: number;

    title: string;
    slug: string;
    description: string;
    shortDescription?: string;
    categoryId: string;
    categoryName: string;
    subcategoryId?: string;
    subcategoryName?: string;
    brand?: string;
    condition: ProductCondition;
    tags: string[];

    price: number;
    compareAtPrice?: number; // for discount badges (e.g. -25% OFF)
    costPrice?: number;
    stock: number;
    lowStockThreshold?: number;
    soldCount: number;

    images: string[];
    thumbnailUrl: string;

    hasVariants: boolean;
    variants?: ProductVariant[];
    shipping: ProductShippingInfo;
    location?: ProductLocation;

    rating: number; // 0.0 - 5.0
    reviewCount: number;

    status: ProductStatus;
    featured?: boolean;
    /** Set by the backend while a flash sale is scheduled or live (spec 0009); never written by apps. */
    flashSale?: ProductFlashSale;
    /** Whether it can be returned for a change of mind (spec 0009 returns); faults always can. Default true. */
    returnable?: boolean;
    /** Set by the backend while a paid boost runs (spec 0009): shown first and labelled "Sponsored". */
    boostedUntil?: { toMillis: () => number };
    /** Team buying (spec 0009): the price each member pays when a team of `size` forms. Set only by setTeamBuy. */
    teamBuy?: { price: number; size: number };
    /** Specifications table (spec 0009 product page), e.g. {name: "Voltage", value: "18V"}; edited by the seller. */
    attributes?: ProductAttribute[];
    verifiedByAdmin?: boolean;

    createdAt?: any;
    updatedAt?: any;
}

export type ProductPaymentStatus =
    | "unpaid" // legacy orders from before server-side checkout
    | "awaiting_payment" // card checkout started; waiting for Paystack to confirm
    | "payment_failed" // card payment abandoned or failed; order cancelled
    | "escrow_held"
    | "escrow_released"
    | "refunded";
export type ProductDeliveryStatus =
    /** Team buying (spec 0009): paid, waiting for the team to fill; can't ship yet. */
    | "awaiting_team"
    | "order_placed"
    | "confirmed"
    | "processing"
    | "dispatched"
    /** Order lifecycle (spec 0009): the seller says it was delivered; completes 72h later unless the buyer acts. */
    | "delivery_claimed"
    /** Pickup orders: ready at the seller's for the buyer to collect. */
    | "ready_for_pickup"
    /** Returns window (spec 0009 Phase 3): delivered, the money still held until returnWindowEndsAt. */
    | "delivered"
    /** The buyer asked to return it; the seller answers by returnRespondBy (silence accepts). */
    | "return_requested"
    /** The buyer sends it back by returnSendBy, or the return lapses. */
    | "return_accepted"
    /** On its way back; the seller confirms by returnReceiveBy, or the buyer is refunded. */
    | "return_shipped"
    /** Came back and refunded. */
    | "returned"
    | "completed"
    | "disputed"
    | "cancelled";

/** A buyer's return request (spec 0009 returns window), written by the server. */
export interface ProductReturnRequest {
    status: "pending" | "accepted" | "refunded" | "withdrawn" | "lapsed";
    reason: string;
    label: string;
    details?: string;
    images?: string[];
    /** The seller's fault: a full refund, and the seller arranges the postage when returnShipping is seller_if_fault. */
    fault: boolean;
    /** Who arranges and pays the postage back. */
    shippedBy: "buyer" | "seller";
    requestedAt: any;
    acceptedBy?: "seller" | "system";
    answeredAt?: any;
    /** Where and how to send it, from the seller. */
    instructions?: string;
}

/** One step in an order's history (spec 0009 lifecycle), written by the server. */
export interface ProductOrderHistoryEntry {
    status: string;
    by: "buyer" | "seller" | "system" | "admin";
    byUid?: string;
    note?: string;
    at: any;
}

/** Seller performance over the last 90 days (seller_stats/{uid}), rebuilt daily. */
export interface SellerStats {
    orders: number;
    acceptanceRate: number | null;
    avgAcceptHours: number | null;
    onTimeRate: number | null;
    cancellationRate: number | null;
    usualShipDays: number | null;
    /** All-time, across the seller's listings. */
    itemsSold?: number;
    /** Average product rating, weighted by reviews; null with none. */
    rating?: number | null;
    ratingCount?: number;
    windowDays: number;
    updatedAt?: any;
}

export interface ProductOrderItem {
    productId: string;
    title: string;
    thumbnailUrl: string;
    variantId?: string;
    variantTitle?: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    providerId: string;
    providerName?: string;
    /** Whether this line could be returned for a change of mind, as it was at purchase (missing on older orders: yes). */
    returnable?: boolean;
}

export interface ProductShippingAddress {
    fullName: string;
    phone: string;
    alternatePhone?: string;
    street: string;
    city: string;
    state: string;
    stateCode?: string; // geo_regions id, set by the server when the state is recognised
    cityId?: string | null;
    postalCode?: string;
    deliveryInstructions?: string;
}

export interface ProductOrder {
    /** Team buying (spec 0009): the team this order belongs to (group_buys/{id}). */
    groupBuyId?: string;
    id: string;
    orderNumber: string;
    buyerId: string;
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string;

    providerId: string;
    providerName: string;

    items: ProductOrderItem[];
    subtotal: number;
    shippingFee: number;
    shippingQuote?: ShippingQuoteSnapshot | null; // null for sellers on the legacy flat fee
    platformFee: number;
    totalAmount: number;

    shippingAddress: ProductShippingAddress;
    deliveryOption: "standard_delivery" | "express_delivery" | "pickup";
    trackingInfo?: {
        courierName?: string;
        trackingNumber?: string;
        riderName?: string;
        riderPhone?: string;
        dispatchDate?: any;
        estimatedDeliveryDate?: any;
        pickupAddress?: string;
        dispatchNotes?: string;
        deliveredAt?: any;
    };

    paymentMethod: "paystack" | "wallet" | "credit";
    paymentReference: string;
    paymentStatus: ProductPaymentStatus;
    deliveryStatus: ProductDeliveryStatus;

    deliveryPin?: string;
    disputeReason?: string;
    disputeCategory?: string;
    disputedAt?: any;

    // ---- Order lifecycle (spec 0009): every waiting state has a deadline (Timestamps) ----
    history?: ProductOrderHistoryEntry[];
    /** When the seller's clock started (paid, or the team filled). */
    placedAt?: any;
    /** The seller accepts or declines by this, or the order is cancelled and refunded. */
    acceptBy?: any;
    acceptedAt?: any;
    /** The seller's handling days when they accepted. */
    handlingDays?: number;
    /** Ship (or have ready for pickup) by this; after it the buyer may cancel at once. */
    shipBy?: any;
    dispatchedAt?: any;
    /** Expected to arrive by this; after it the buyer can report it not received. */
    deliverBy?: any;
    deliveryOverdue?: boolean;
    deliveryClaimedAt?: any;
    deliveryPhotoUrl?: string;
    deliveryNote?: string;
    /** Completes on its own at this time unless the buyer confirms or disputes first. */
    autoCompleteAt?: any;
    readyAt?: any;
    pickupBy?: any;
    pickupNote?: string;
    failedAttempts?: number;
    cancellationRequest?: { status: "pending" | "approved" | "refused"; reason: string; note?: string; requestedAt: any; answeredAt?: any };
    cancelRespondBy?: any;
    cancelledBy?: "buyer" | "seller" | "system" | "admin";
    cancelReason?: string;
    cancelNote?: string;
    cancelledAt?: any;
    refundAmount?: number;
    refundMethod?: "card" | "wallet" | "wallet_credit";
    refundStatus?: "processing" | "refunded";
    sellerKeptFee?: number;
    creditAmount?: number;
    discountAmount?: number;
    needsAdmin?: { reason: string; at: any } | null;

    // ---- Returns window (spec 0009 Phase 3) ----
    /** When the items were handed over; the window counts from here. */
    deliveredAt?: any;
    returnWindowEndsAt?: any;
    returnRequest?: ProductReturnRequest;
    returnRespondBy?: any;
    returnSendBy?: any;
    returnShipment?: { courierName: string; trackingNumber?: string; note?: string; sentAt: any };
    returnReceiveBy?: any;
    returnedAt?: any;
    completedAt?: any;
    payoutAmount?: number;

    createdAt?: any;
    updatedAt?: any;
}

export interface ProductCategory {
    id: string;
    name: string;
    slug: string;
    icon: string;
    imageUrl?: string;
    description?: string;
    subcategories: Array<{
        id: string;
        name: string;
        slug: string;
    }>;
    order: number;
    isActive: boolean;
}

export interface ProductReview {
    id: string;
    productId: string;
    orderId?: string;
    buyerId: string;
    buyerName: string;
    buyerAvatar?: string;
    rating: number;
    title?: string;
    comment: string;
    images?: string[];
    sellerReply?: {
        comment: string;
        repliedAt: any;
    };
    helpfulCount: number;
    createdAt?: any;
}

export const DEFAULT_PRODUCT_CATEGORIES: ProductCategory[] = [
    {
        id: "cat_tools_hardware",
        name: "Tools & Hardware",
        slug: "tools-hardware",
        icon: "Wrench",
        description: "Power tools, hand tools, plumbing and electrical repair kits",
        subcategories: [
            { id: "sub_power_tools", name: "Power Tools", slug: "power-tools" },
            { id: "sub_hand_tools", name: "Hand Tools", slug: "hand-tools" },
            { id: "sub_plumbing_tools", name: "Plumbing Equipment", slug: "plumbing-equipment" },
            { id: "sub_fasteners_fixings", name: "Fasteners & Fixings", slug: "fasteners-fixings" },
            { id: "sub_safety_workwear", name: "Safety & Workwear", slug: "safety-workwear" },
        ],
        order: 1,
        isActive: true,
    },
    {
        id: "cat_electronics_testing",
        name: "Electronics & Testing",
        slug: "electronics-testing",
        icon: "Cpu",
        description: "Multimeters, diagnostic scanners, soldering gear and testing meters",
        subcategories: [
            { id: "sub_testing_meters", name: "Diagnostic & Multimeters", slug: "diagnostic-multimeters" },
            { id: "sub_soldering_gear", name: "Soldering & Circuit Tools", slug: "soldering-circuit-tools" },
            { id: "sub_cables_wiring", name: "Cables, Adapters & Wiring", slug: "cables-wiring" },
            { id: "sub_solar_inverters", name: "Solar & Power Inverters", slug: "solar-inverters" },
        ],
        order: 2,
        isActive: true,
    },
    {
        id: "cat_beauty_salon",
        name: "Beauty & Salon Equipment",
        slug: "beauty-salon",
        icon: "Sparkles",
        description: "Hair steamers, barber clippers, dryer hoods and aesthetic devices",
        subcategories: [
            { id: "sub_hair_equipment", name: "Hair Styling & Steamers", slug: "hair-styling-steamers" },
            { id: "sub_barber_gear", name: "Pro Clippers & Trimmers", slug: "pro-clippers-trimmers" },
            { id: "sub_nail_care", name: "Nail Care & UV Dryers", slug: "nail-care" },
            { id: "sub_spa_treatment", name: "Spa & Treatment Beds", slug: "spa-treatment" },
        ],
        order: 3,
        isActive: true,
    },
    {
        id: "cat_home_cleaning",
        name: "Home, Cleaning & Garden",
        slug: "home-cleaning",
        icon: "SprayCan",
        description: "Pressure washers, industrial vacuums, sprayers and cleaning machines",
        subcategories: [
            { id: "sub_pressure_washers", name: "Pressure Washers", slug: "pressure-washers" },
            { id: "sub_industrial_vacuums", name: "Industrial Vacuums", slug: "industrial-vacuums" },
            { id: "sub_floor_polishers", name: "Floor Polishers & Steam Mops", slug: "floor-polishers" },
            { id: "sub_garden_lawn", name: "Garden & Lawn Equipment", slug: "garden-lawn" },
        ],
        order: 4,
        isActive: true,
    },
    {
        id: "cat_catering_kitchen",
        name: "Catering & Commercial Kitchen",
        slug: "catering-kitchen",
        icon: "Utensils",
        description: "Heavy duty blenders, fryers, food processors and warmer displays",
        subcategories: [
            { id: "sub_commercial_blenders", name: "Commercial Blenders", slug: "commercial-blenders" },
            { id: "sub_bakery_fryers", name: "Fryers & Warmers", slug: "fryers-warmers" },
            { id: "sub_commercial_ovens", name: "Commercial Ovens & Cookers", slug: "commercial-ovens" },
            { id: "sub_food_prep", name: "Food Prep & Slicers", slug: "food-prep" },
        ],
        order: 5,
        isActive: true,
    },
    {
        id: "cat_automotive",
        name: "Automotive Parts & Tools",
        slug: "automotive",
        icon: "Car",
        description: "Diagnostic scanners, car jacks, battery chargers and detailing gear",
        subcategories: [
            { id: "sub_auto_scanners", name: "OBD Diagnostic Scanners", slug: "obd-scanners" },
            { id: "sub_auto_jacks", name: "Hydraulic Jacks & Stands", slug: "hydraulic-jacks" },
            { id: "sub_auto_battery", name: "Battery Chargers & Jump Starters", slug: "battery-chargers" },
            { id: "sub_auto_detailing", name: "Car Polishers & Detailing", slug: "car-detailing" },
        ],
        order: 6,
        isActive: true,
    },
    {
        id: "cat_construction",
        name: "Building & Construction Materials",
        slug: "building-construction",
        icon: "Hammer",
        description: "Paints, sealants, plumbing fittings, electrical fixtures and safety gear",
        subcategories: [
            { id: "sub_paint_sealants", name: "Paints, Sealants & Adhesives", slug: "paints-sealants" },
            { id: "sub_electrical_fixtures", name: "Electrical Breakers & Fixtures", slug: "electrical-fixtures" },
            { id: "sub_plumbing_pipes", name: "Plumbing Pipes & Valves", slug: "plumbing-pipes" },
            { id: "sub_tiles_materials", name: "Tiles, Adhesives & Grouts", slug: "tiles-materials" },
        ],
        order: 7,
        isActive: true,
    },
];

export interface MarketplaceCoupon {
    id: string;
    code: string;
    title: string;
    description?: string;
    discountType: "percentage" | "fixed";
    discountValue: number; // e.g. 10 for 10% or 1000 for ₦1000
    minOrderAmount?: number;
    maxDiscountAmount?: number;
    validUntil?: any;
    isActive: boolean;
}

export interface WishlistItem {
    productId: string;
    productTitle: string;
    thumbnailUrl: string;
    price: number;
    compareAtPrice?: number;
    categoryName: string;
    providerId: string;
    providerName: string;
    stock: number;
    addedAt: any;
}
