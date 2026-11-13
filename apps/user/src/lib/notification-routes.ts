/**
 * World-Class Notification Target Route Resolver for User App
 * Maps any notification (in-app, push, background, or action) to its canonical route.
 */
export interface NotificationRoutingInput {
    link?: string;
    category?: string;
    type?: string;
    data?: Record<string, any>;
}

/**
 * A notification link reduced to a path inside this app, or undefined. Links come from
 * notification payloads, and the result is assigned to window.location.href / opened in
 * a window, so a "javascript:" link would run in the app and an outside URL would send
 * the person to another site from an EazyBuka notification.
 */
export function toInternalPath(link: unknown, origin = typeof window !== "undefined" ? window.location.origin : "https://app.invalid"): string | undefined {
    if (typeof link !== "string" || !link.trim()) return undefined;
    try {
        const url = new URL(link.trim(), origin);
        if (url.origin !== origin || !/^https?:$/.test(url.protocol)) return undefined;
        return `${url.pathname}${url.search}${url.hash}`;
    } catch {
        return undefined;
    }
}

export function resolveUserNotificationRoute(notif: NotificationRoutingInput): string {
    const link = toInternalPath(notif.link);
    const data = notif.data || {};
    const category = notif.category?.toLowerCase();
    const type = (notif.type || data.type || '').toLowerCase();

    // 1. Direct consultation call
    if ((type === 'consultation_call' || data.click_action === 'OPEN_CONSULTATION_CALL') && data.orderId) {
        const mode = data.mode === 'audio' ? 'audio' : 'video';
        return `/field-experts/consultation-call?orderId=${data.orderId}&mode=${mode}`;
    }

    // 2. Explicit link normalization
    if (link) {
        // If provider format /bookings/services/:id, translate to user /order/:id
        if (link.startsWith('/bookings/services/')) {
            const id = link.split('/')[3];
            return id ? `/order/${id}` : '/order';
        }
        if (link.startsWith('/bookings/consultations/')) {
            const id = link.split('/')[3];
            return id ? `/order/consultation/${id}` : '/order';
        }
        // Normalize /orders/:id to /order/:id
        if (link.startsWith('/orders/')) {
            const id = link.split('/')[2];
            return id ? `/order/${id}` : '/order';
        }
        if (link === '/orders') {
            return '/order';
        }
        // If payment summary link
        if (link.startsWith('/services/payment-summary/')) {
            const id = link.split('/')[3];
            return id ? `/services/payment-summary?requestId=${id}` : '/services/payment-summary';
        }
        // Certificates
        if (type.includes('certificate') && data.certificateId) {
            return `/verify-certificate/${data.certificateId}`;
        }
        return link;
    }

    // 3. Metadata-driven targets
    if (data.orderId) {
        if (category === 'consultation' || type.includes('consultation')) {
            return `/order/consultation/${data.orderId}`;
        }
        return `/order/${data.orderId}`;
    }

    if (data.requestId) {
        if (type.includes('accept') || type.includes('payment') || type === 'service_request_accepted') {
            return `/services/payment-summary?requestId=${data.requestId}`;
        }
        if (category === 'consultation' || type.includes('consultation')) {
            return `/field-experts/match-result/${data.requestId}`;
        }
        return `/services/match-result/${data.requestId}`;
    }

    if (data.conversationId) {
        return `/messages?conversationId=${data.conversationId}`;
    }

    if (data.courseId) {
        if (type.includes('learn') || type.includes('lesson')) {
            return `/courses/${data.courseId}/learn`;
        }
        return `/courses/${data.courseId}`;
    }

    if (data.certificateId) {
        return `/verify-certificate/${data.certificateId}`;
    }

    if (data.eventId) {
        return `/events/${data.eventId}`;
    }

    // 4. Category-based intelligent fallbacks
    if (category === 'wallet' || type.includes('wallet') || type.includes('refund') || type.includes('payout')) {
        return '/wallet';
    }

    if (category === 'message' || type.includes('message')) {
        return '/messages';
    }

    if (category === 'order') {
        return '/order';
    }

    if (category === 'consultation') {
        return '/field-experts';
    }

    return '/dashboard';
}
