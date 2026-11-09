import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

/**
 * "Install app" should install in one tap when Chrome offers its own dialog,
 * and only fall back to the step-by-step guide when it doesn't.
 * Boundary mocked: analytics.
 */

vi.mock("@/lib/analytics", () => ({ logAnalyticsEvent: vi.fn() }));

// jsdom has no matchMedia; the page is a normal browser tab, not the installed app.
window.matchMedia = vi.fn(() => ({ matches: false }) as MediaQueryList);

import { installOrOpenGuide, useInstallPrompt } from "./use-install-prompt";

/** What Chrome dispatches when the app can be installed. */
function offerInstall(outcome: "accepted" | "dismissed") {
    const event = new Event("beforeinstallprompt") as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
    };
    event.prompt = vi.fn(() => Promise.resolve());
    event.userChoice = Promise.resolve({ outcome });
    window.dispatchEvent(event);
    return event;
}

describe("installOrOpenGuide", () => {
    let guideOpened: ReturnType<typeof vi.fn<(e: Event) => void>>;

    beforeEach(() => {
        guideOpened = vi.fn<(e: Event) => void>();
        window.addEventListener("eazybuka:open-install-guide", guideOpened);
    });

    it("opens the browser's install dialog directly when one is on offer", async () => {
        const event = offerInstall("accepted");
        await expect(installOrOpenGuide("sidebar")).resolves.toBe("accepted");
        expect(event.prompt).toHaveBeenCalledTimes(1);
        expect(guideOpened).not.toHaveBeenCalled();
    });

    it("opens the guide when there is no dialog to show (the last one was used)", async () => {
        await expect(installOrOpenGuide("sidebar")).resolves.toBe("guide");
        expect(guideOpened).toHaveBeenCalledTimes(1);
    });

    it("remembers a turned-down dialog so the guide can say so", async () => {
        const { result } = renderHook(() => useInstallPrompt());
        expect(result.current.declined).toBe(false);
        act(() => {
            offerInstall("dismissed");
        });
        expect(result.current.canInstallNatively).toBe(true);
        await act(async () => {
            await expect(installOrOpenGuide("sidebar")).resolves.toBe("dismissed");
        });
        expect(result.current.declined).toBe(true);
        expect(result.current.canInstallNatively).toBe(false);
    });
});
