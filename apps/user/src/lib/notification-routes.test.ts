import { describe, it, expect } from "vitest";
import { resolveUserNotificationRoute, toInternalPath } from "./notification-routes";

/**
 * Notification links end up in window.location.href (the in-app toast) and
 * clients.openWindow (the service worker), so only paths inside the app may get through.
 */
describe("notification links", () => {
    const origin = "https://app.eazybuka.test";

    it("keeps paths inside the app, with their query and hash", () => {
        expect(toInternalPath("/order/abc?tab=chat#top", origin)).toBe("/order/abc?tab=chat#top");
        expect(toInternalPath(`${origin}/wallet`, origin)).toBe("/wallet");
    });

    it("drops scripts, other sites and other schemes", () => {
        for (const bad of [
            "javascript:alert(document.cookie)",
            " JaVaScRiPt:alert(1)",
            "https://evil.example/login",
            "//evil.example/login",
            "/\\evil.example",
            "data:text/html,<script>alert(1)</script>",
            "tel:+2348000000000",
            "",
            undefined,
            42,
        ]) {
            expect(toInternalPath(bad, origin)).toBeUndefined();
        }
    });

    it("routes a notification with a bad link by its type instead of following the link", () => {
        const route = resolveUserNotificationRoute({ link: "javascript:alert(1)", data: {} });
        expect(route.startsWith("/")).toBe(true);
        expect(route.toLowerCase()).not.toContain("javascript");
        expect(resolveUserNotificationRoute({ link: "https://evil.example/x", data: {} })).not.toContain("evil.example");
    });

    it("still follows a normal in-app link", () => {
        expect(resolveUserNotificationRoute({ link: "/wallet" })).toBe("/wallet");
    });
});
