import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePagination } from "./use-pagination";

const list = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("usePagination", () => {
    it("returns the first page and the page count", () => {
        const { result } = renderHook(() => usePagination(list(25)));
        expect(result.current.pageItems).toEqual(list(10));
        expect(result.current.pageCount).toBe(3);
        expect(result.current.paginationProps.total).toBe(25);
    });

    it("moves between pages and keeps the request in range", () => {
        const { result } = renderHook(() => usePagination(list(25)));
        act(() => result.current.paginationProps.onPageChange(2));
        expect(result.current.pageItems).toEqual([20, 21, 22, 23, 24]);
        act(() => result.current.paginationProps.onPageChange(9));
        expect(result.current.pageIndex).toBe(2);
    });

    it("goes back to page 1 when the page size changes", () => {
        const { result } = renderHook(() => usePagination(list(25)));
        act(() => result.current.paginationProps.onPageChange(1));
        act(() => result.current.paginationProps.onPageSizeChange(20));
        expect(result.current.pageIndex).toBe(0);
        expect(result.current.pageItems).toHaveLength(20);
    });

    it("stays on a real page when a live list shrinks", () => {
        const { result, rerender } = renderHook(({ items }) => usePagination(items), {
            initialProps: { items: list(25) },
        });
        act(() => result.current.paginationProps.onPageChange(2));
        rerender({ items: list(12) });
        expect(result.current.pageIndex).toBe(1);
        expect(result.current.pageItems).toEqual([10, 11]);
    });

    it("keeps the current page when a new item arrives", () => {
        const { result, rerender } = renderHook(({ items }) => usePagination(items), {
            initialProps: { items: list(25) },
        });
        act(() => result.current.paginationProps.onPageChange(1));
        rerender({ items: list(26) });
        expect(result.current.pageIndex).toBe(1);
    });

    it("handles an empty list", () => {
        const { result } = renderHook(() => usePagination([] as number[]));
        expect(result.current.pageItems).toEqual([]);
        expect(result.current.pageCount).toBe(1);
        expect(result.current.pageIndex).toBe(0);
    });
});
