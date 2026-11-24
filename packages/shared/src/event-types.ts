export type EventType = "physical" | "virtual" | "hybrid";
export type EventStatus =
    | "draft"
    | "pending_approval"
    | "published"
    | "ongoing"
    | "completed"
    | "cancelled"
    | "suspended";

export type TicketTierType = "free" | "paid";
export type TicketSaleStatus = "active" | "sold_out" | "sales_ended" | "hidden";

export interface TicketTier {
    id: string; // unique tier id e.g. "tier_regular_1"
    name: string; // e.g. "Early Bird", "General Admission", "VIP", "Table"
    description?: string;
    type: TicketTierType;
    price: number; // in NGN (0 for free)
    totalStock: number; // total capacity for this tier
    remainingStock: number; // remaining purchasable count
    maxPerOrder: number; // e.g. 5
    salesStartDate?: string;
    salesEndDate?: string;
    perks?: string[]; // e.g. ["Front row seat", "Complimentary drink", "Backstage pass"]
}

export type EventCategory =
    | "Technology"
    | "Business & Networking"
    | "Arts & Culture"
    | "Music & Concerts"
    | "Food & Drink"
    | "Health & Wellness"
    | "Education & Workshop"
    | "Sports"
    | "Religion & Spirituality"
    | "Other";

export interface EventDocument {
    id: string;
    providerId: string;
    providerName: string;
    providerAvatar?: string;
    providerEmail?: string;
    providerPhone?: string;

    // Event Details
    title: string;
    category: EventCategory;
    description: string;
    bannerUrl: string;
    galleryUrls?: string[];

    // Logistics
    eventType: EventType;
    venueName?: string; // e.g. "Landmark Centre, Victoria Island"
    venueAddress?: string;
    venueCity?: string;
    venueState?: string;
    coordinates?: { lat: number; lng: number };
    virtualPlatform?: "Zoom" | "Google Meet" | "YouTube Live" | "Custom";
    /** Only while creating: saved to events/{id}/private/access, never on the public doc. Ticket holders read it via getEventAccess. */
    virtualJoinUrl?: string;
    /** Only while creating, like virtualJoinUrl. */
    virtualInstructions?: string;

    // Timing
    startDateTime: string; // ISO 8601
    endDateTime: string; // ISO 8601
    timezone?: string;

    // Ticketing Configuration
    ticketTiers: TicketTier[];
    totalCapacity: number;
    totalTicketsSold: number;
    grossRevenue: number; // NGN

    // Moderation & Lifecycle
    status: EventStatus;
    isFeatured?: boolean;
    rejectionReason?: string;
    refundPolicy: "no_refunds" | "flexible_48h" | "moderate_7d" | "manual_request";

    createdAt?: any;
    updatedAt?: any;
}

export interface EventOrderItem {
    tierId: string;
    tierName: string;
    unitPrice: number;
    quantity: number;
    subtotal: number;
}

export interface EventOrder {
    id: string; // orderId e.g. "EVO_84920481"
    userId: string;
    userName: string;
    userEmail: string;
    userPhone?: string;
    eventId: string;
    eventTitle: string;
    eventBannerUrl: string;
    eventStartDateTime: string;
    venueDisplay: string;
    providerId: string;
    providerName?: string;

    // Breakdown
    items: EventOrderItem[];
    totalQuantity: number;
    subtotal: number;
    platformFee: number;
    vat: number;
    grandTotal: number;

    // Payment
    paymentStatus: "paid" | "free" | "pending" | "failed" | "refunded";
    paymentReference?: string; // Paystack ref
    paidAt?: any;

    createdAt?: any;
}

export interface EventTicketPass {
    id: string; // unique ticket id e.g. "TKT_918239"
    orderId: string;
    eventId: string;
    eventTitle: string;
    eventBannerUrl?: string;
    eventStartDateTime: string;
    venueDisplay: string;
    providerId: string;
    userId: string;

    attendeeName: string;
    attendeeEmail: string;
    attendeePhone?: string;
    tierId: string;
    tierName: string;
    pricePaid: number;

    // Cryptographic & Gate Verification
    ticketCode: string; // Secure unique verification code encoded in QR
    qrPayload: string; // JSON with ticketId, eventId, and signature

    // Gate check-in status
    status: "valid" | "checked_in" | "cancelled" | "refunded";
    checkedInAt?: any;
    checkedInBy?: string; // provider uid

    createdAt?: any;
}

export interface EventRefundRequest {
    id: string;
    orderId: string;
    ticketId?: string;
    eventId: string;
    userId: string;
    userName: string;
    userEmail: string;
    providerId: string;
    amount: number;
    reason: string;
    status: "pending" | "approved_provider" | "approved_admin" | "rejected";
    rejectionReason?: string;
    createdAt?: any;
    resolvedAt?: any;
}
