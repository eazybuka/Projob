import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const SITE = "EazyBuka Provider";

// First match wins, so more specific paths come first.
const TITLES: [RegExp, string][] = [
    [/^\/$/, "Sign In"],
    [/^\/sign-up/, "Sign Up"],
    [/^\/forgot-password/, "Reset Password"],
    [/^\/dashboard\/verify/, "Verification"],
    [/^\/dashboard/, "Dashboard"],
    [/^\/service-provider\/service-verification\/select-services/, "Select Services"],
    [/^\/service-provider\/service-verification\/upload-work-proof/, "Upload Work Proof"],
    [/^\/service-provider\/service-verification/, "Service Verification"],
    [/^\/service-provider/, "Services"],
    [/^\/field-experts\/consultations/, "Consultations"],
    [/^\/field-experts\/service-verification\/add-details/, "Expert Details"],
    [/^\/field-experts\/service-verification\/upload-course/, "Upload Course"],
    [/^\/field-experts\/service-verification/, "Expert Verification"],
    [/^\/field-experts\/course-details\//, "Course Details"],
    [/^\/field-experts\/consultation-details\//, "Consultation Details"],
    [/^\/field-experts\/(service-course|courses)/, "My Courses"],
    [/^\/field-experts\/upload-course/, "Upload Course"],
    [/^\/field-experts\/create-consultation/, "Create Consultation"],
    [/^\/field-experts\/grade-candidate/, "Grade Candidate"],
    [/^\/field-experts/, "Field Expert"],
    [/^\/events\/add-event/, "Create Event"],
    [/^\/events\/event-details\//, "Event Details"],
    [/^\/events\/check-in-guest/, "Check In Guests"],
    [/^\/events/, "Events"],
    [/^\/bookings\/consultation-call/, "Consultation Call"],
    [/^\/bookings\/message-client/, "Message Client"],
    [/^\/bookings\/grade-candidate/, "Grade Candidate"],
    [/^\/bookings\/.+/, "Booking Details"],
    [/^\/bookings/, "Bookings"],
    [/^\/orders?\/.+/, "Order Details"],
    [/^\/orders?/, "Orders"],
    [/^\/messages/, "Messages"],
    [/^\/notifications/, "Notifications"],
    [/^\/marketplace\/products\/new/, "New Product"],
    [/^\/marketplace\/products\/.+\/edit/, "Edit Product"],
    [/^\/marketplace\/products/, "Products"],
    [/^\/marketplace\/orders/, "Marketplace Orders"],
    [/^\/marketplace\/shipping/, "Shipping"],
    [/^\/marketplace\/promoters/, "Promoters"],
    [/^\/marketplace/, "Marketplace"],
    [/^\/wallet\/withdraw-funds/, "Withdraw Funds"],
    [/^\/wallet\/topup-wallet/, "Top Up Wallet"],
    [/^\/wallet/, "Wallet"],
    [/^\/settings/, "Settings"],
    [/^\/payment\/callback/, "Payment"],
];

/** Gives every route its own browser-tab title, e.g. "Products | EazyBuka Provider". */
export function useRouteTitle() {
    const { pathname } = useLocation();
    useEffect(() => {
        const match = TITLES.find(([pattern]) => pattern.test(pathname));
        document.title = match ? `${match[1]} | ${SITE}` : SITE;
    }, [pathname]);
}
