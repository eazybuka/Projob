import { useState } from "react";
import type { TablePaginationProps } from "@/components/ui/table";

/**
 * Client-side paging for card lists, the same as DataTable's: pass the full
 * list, render `pageItems`, and spread `paginationProps` onto <TablePagination>.
 * The page stays in range when a live list shrinks, and a new item arriving
 * doesn't move the user off the page they're on.
 */
export function usePagination<T>(items: T[], initialPageSize = 10) {
    const [pageSize, setPageSize] = useState(initialPageSize);
    const [requestedPage, setRequestedPage] = useState(0);

    const total = items.length;
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    // Derived, not stored, so a shrinking list can't leave us on an empty page.
    const pageIndex = Math.min(requestedPage, pageCount - 1);
    const pageItems = items.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);

    const paginationProps: Omit<TablePaginationProps, "pageSizeOptions" | "className"> = {
        pageIndex,
        pageCount,
        pageSize,
        total,
        onPageChange: (i) => setRequestedPage(Math.max(0, Math.min(i, pageCount - 1))),
        onPageSizeChange: (n) => {
            setPageSize(n);
            setRequestedPage(0);
        },
    };

    return { pageItems, pageIndex, pageCount, paginationProps };
}
