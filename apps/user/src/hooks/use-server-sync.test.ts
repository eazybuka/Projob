import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useServerSync } from "./use-server-sync";

// UI-05: "Updating…" until the server has confirmed every list on the page.
describe("useServerSync", () => {
    it("is syncing until every listener has a server-confirmed snapshot", () => {
        const { result } = renderHook(() => useServerSync(["a", "b"]));
        expect(result.current.syncing).toBe(true);
        act(() => result.current.mark("a", { metadata: { fromCache: true } }));
        act(() => result.current.mark("a", { metadata: { fromCache: false } }));
        expect(result.current.syncing).toBe(true);
        act(() => result.current.mark("b", { metadata: { fromCache: false } }));
        expect(result.current.syncing).toBe(false);
        // Losing the connection puts it back.
        act(() => result.current.mark("b", { metadata: { fromCache: true } }));
        expect(result.current.syncing).toBe(true);
    });
});
