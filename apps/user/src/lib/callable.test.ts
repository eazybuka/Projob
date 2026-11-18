// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ next: null as null | (() => Promise<unknown>) }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => () => calls.next!() }));
import { CONNECTION_MESSAGE, httpsCallable } from "./callable";

// PERF-03 / BUG-065: a form pressed with no connection says so, instead of "internal".
describe("httpsCallable", () => {
    afterEach(() => vi.restoreAllMocks());
    const fail = (code: string, message: string) => () => Promise.reject(Object.assign(new Error(message), { code }));
    const fn = () => httpsCallable({} as never, "anything");

    it("explains a dropped connection", async () => {
        calls.next = fail("functions/internal", "internal");
        await expect(fn()({})).rejects.toMatchObject({ message: CONNECTION_MESSAGE, code: "functions/internal" });
        calls.next = fail("functions/unavailable", "unavailable");
        await expect(fn()({})).rejects.toThrow(CONNECTION_MESSAGE);
    });

    it("explains any failure while the device is offline", async () => {
        vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        calls.next = fail("functions/failed-precondition", "whatever");
        await expect(fn()({})).rejects.toThrow(CONNECTION_MESSAGE);
    });

    it("passes the server's own reasons, and a server crash, through unchanged", async () => {
        calls.next = fail("functions/failed-precondition", "Only 2 left in stock");
        await expect(fn()({})).rejects.toThrow("Only 2 left in stock");
        calls.next = fail("functions/internal", "INTERNAL");
        await expect(fn()({})).rejects.toThrow("INTERNAL");
    });

    it("returns the result when the call works", async () => {
        calls.next = () => Promise.resolve({ data: { ok: true } });
        await expect(fn()({})).resolves.toEqual({ data: { ok: true } });
    });
});
