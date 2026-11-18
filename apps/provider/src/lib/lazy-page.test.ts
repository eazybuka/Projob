// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPage } from "./lazy-page";

// UI-05: a page whose code can't be downloaded doesn't drop the person on the error screen.
describe("loadPage", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        sessionStorage.clear();
    });

    it("retries once when the download fails", async () => {
        const load = vi.fn().mockRejectedValueOnce(new Error("Failed to fetch dynamically imported module")).mockResolvedValue({ default: "Page" });
        await expect(loadPage(load)).resolves.toEqual({ default: "Page" });
        expect(load).toHaveBeenCalledTimes(2);
    });

    it("offline: waits for the connection, then loads", async () => {
        vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ default: "Page" });
        const page = loadPage(load);
        await new Promise((r) => setTimeout(r, 20));
        expect(load).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new Event("online"));
        await expect(page).resolves.toEqual({ default: "Page" });
    });

    it("reloads the app once for a new version, then gives up instead of looping", async () => {
        const reload = vi.fn();
        vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload } as Location);
        const failing = () => vi.fn().mockRejectedValue(new Error("Failed to fetch dynamically imported module"));
        void loadPage(failing());
        await new Promise((r) => setTimeout(r, 1100));
        expect(reload).toHaveBeenCalledTimes(1);
        await expect(loadPage(failing())).rejects.toThrow(/dynamically imported/);
        expect(reload).toHaveBeenCalledTimes(1);
    });
});
