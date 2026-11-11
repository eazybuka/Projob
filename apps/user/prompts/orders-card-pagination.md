# Pagination for the Orders page's Products and Pending tabs

## Why
On `/orders`, Services, Events and Consultations render through `DataTable` and page 10 at a time.
Products (`productOrders.map`) and Pending (`pendingRequests.map`) render their own cards and list
everything. Users with many orders scroll a very long page.

## Approach
- Pull `DataTable`'s pager footer out into an exported `TablePagination` component in
  `src/components/ui/table.tsx` (props: `pageIndex`, `pageCount`, `pageSize`, `total`,
  `pageSizeOptions`, `onPageChange`, `onPageSizeChange`). `DataTable` renders it, so its footer looks and works the same as before.
  The file stays identical in apps/user and apps/provider.
- New `src/hooks/use-pagination.ts`: `usePagination(items, initialPageSize = 10)` returns
  the page slice plus the props `TablePagination` needs. It clamps the page when the list
  shrinks (live `onSnapshot` updates). A new item doesn't reset the page.
- Products and Pending keep their card designs, map over the page slice instead of the whole list,
  and render `<TablePagination>` under the cards.
- Changing page scrolls the list back to its top so the user sees the first card of the new page.

## Out of scope
Server-side (Firestore cursor) pagination. Data is still loaded in full via `onSnapshot`.

## Checks
`tsc -b` (user + provider), eslint on the changed files, unit tests for `usePagination`, and the existing `table.test.tsx`.
