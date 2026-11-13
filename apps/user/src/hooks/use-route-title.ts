import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const SITE = "EazyBuka";

// First match wins, so more specific paths come first.
const TITLES: [RegExp, string][] = [
    [/^\/$/, "Sign In"],
    [/^\/sign-up/, "Sign Up"],
    [/^\/forgot-password/, "Reset Password"],
    [/^\/dashboard/, "Dashboard"],
    [/^\/cart/, "Cart"],
    [/^\/services\/book-service/, "Book a Service"],
    [/^\/services\/payment-summary/, "Payment Summary"],
    [/^\/services\/match-result/, "Finding a Provider"],
    [/^\/services\/service\//, "Service Details"],
    [/^\/services/, "Services"],
    [/^\/events\/checkout/, "Event Checkout"],
    [/^\/events\/.+/, "Event Details"],
    [/^\/events/, "Events"],
    [/^\/field-experts\/consultation-call/, "Consultation Call"],
    [/^\/field-experts\/book-consultation/, "Book a Consultation"],
    [/^\/field-experts\/message-expert/, "Message Expert"],
    [/^\/field-experts\/match-result/, "Finding an Expert"],
    [/^\/field-experts\/.+/, "Field Expert"],
    [/^\/field-experts/, "Field Experts"],
    [/^\/marketplace\/search/, "Search Marketplace"],
    [/^\/marketplace\/product\//, "Product"],
    [/^\/marketplace\/checkout/, "Checkout"],
    [/^\/marketplace\/store\//, "Provider Profile"],
    [/^\/providers\/.+/, "Provider Profile"],
    [/^\/marketplace\/wishlist/, "Wishlist"],
    [/^\/marketplace/, "Marketplace"],
    [/^\/promote\/join/, "Become a Promoter"],
    [/^\/promote/, "Promote"],
    [/^\/orders?\/.+/, "Order Details"],
    [/^\/orders?/, "Orders"],
    [/^\/bookings\/.+/, "Booking Details"],
    [/^\/bookings/, "Bookings"],
    [/^\/notifications/, "Notifications"],
    [/^\/messages/, "Messages"],
    [/^\/wallet/, "Wallet"],
    [/^\/settings/, "Settings"],
    [/^\/courses\/.+\/learn/, "Course Player"],
    [/^\/courses\/.+\/exam\/result/, "Exam Result"],
    [/^\/courses\/.+\/exam/, "Exam"],
    [/^\/courses\/.+\/certificate/, "Certificate"],
    [/^\/courses\/.+/, "Course Details"],
    [/^\/courses/, "Courses"],
    [/^\/verify-certificate/, "Verify Certificate"],
];

/** Gives every route its own browser-tab title, e.g. "Wallet | EazyBuka". */
export function useRouteTitle() {
    const { pathname } = useLocation();
    useEffect(() => {
        const match = TITLES.find(([pattern]) => pattern.test(pathname));
        document.title = match ? `${match[1]} | ${SITE}` : SITE;
    }, [pathname]);
}
