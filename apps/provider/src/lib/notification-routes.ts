/**
 * World-Class Notification Target Route Resolver for Provider App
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

export function resolveProviderNotificationRoute(notif: NotificationRoutingInput): string {
    const link = toInternalPath(notif.link);
    const data = notif.data || {};
    const category = notif.category?.toLowerCase();
    const type = (notif.type || data.type || '').toLowerCase();

    // 1. Direct consultation call
    if ((type === 'consultation_call' || data.click_action === 'OPEN_CONSULTATION_CALL') && data.orderId) {
        const mode = data.mode === 'audio' ? 'audio' : 'video';
        return `/bookings/consultation-call?orderId=${data.orderId}&mode=${mode}`;
    }

    // 2. Explicit link normalization
    if (link) {
        // Normalize user format /order/:id or /orders/:id into provider /bookings/services/:id
        if (link.startsWith('/order/') || link.startsWith('/orders/')) {
            const parts = link.split('/');
            const sub = parts[2];
            if (sub === 'consultation' && parts[3]) {
                return `/bookings/consultations/${parts[3]}`;
            }
            return sub ? `/bookings/services/${sub}` : '/bookings';
        }
        if (link === '/order' || link === '/orders') {
            return '/bookings';
        }
        return link;
    }

    // 3. Metadata-driven targets
    if (data.orderId) {
        if (category === 'consultation' || type.includes('consultation')) {
            return `/bookings/consultations/${data.orderId}`;
        }
        return `/bookings/services/${data.orderId}`;
    }

    if (data.enrollmentId) {
        return `/bookings/grade-candidate?enrollmentId=${data.enrollmentId}`;
    }

    if (data.courseId) {
        return `/field-experts/course-details/${data.courseId}`;
    }

    if (data.conversationId) {
        return `/messages?conversationId=${data.conversationId}`;
    }

    if (data.eventId) {
        return `/events/event-details/${data.eventId}`;
    }

    if (data.requestId) {
        if (category === 'consultation' || type.includes('consultation')) {
            return '/field-experts/consultations?tab=incoming';
        }
        return '/dashboard';
    }

    // 4. Category-based intelligent fallbacks
    if (category === 'wallet' || type.includes('wallet') || type.includes('payout')) {
        return '/wallet';
    }

    if (category === 'message' || type.includes('message')) {
        return '/messages';
    }

    if (category === 'order') {
        return '/bookings';
    }

    if (category === 'consultation') {
        return '/field-experts/consultations';
    }

    return '/dashboard';
}
