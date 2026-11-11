# One DataTable with pagination and filtering (user + provider)

## Today

| App | Screen | Table |
|---|---|---|
| user | `page/order/order.tsx` | `DataTable` ×3 (services, events, consultations history) |
| user | `page/wallet/wallet.tsx` | hand-rolled `<table>`, own search + credit/debit tabs, **no pagination** |
| provider | `pages/bookings/bookings.tsx` | `DataTable` ×3 (services, consultations, courses) |
| provider | `pages/events/event-details.tsx` | `DataTable` (attendees) |
| provider | `pages/wallet/wallet.tsx` | `DataTable` (transactions) |
| provider | `pages/marketplace/products.tsx` | hand-rolled `<table>`, own search + status select, **no pagination** |

`components/ui/table.tsx` exists in both apps as `DataTable` (TanStack Table v8) + `StatusBadge`; the
two copies have drifted. Its pagination is basic: blue (off-brand) buttons, no rows-per-page, "Showing 5
of 40" with no range, page doesn't reset when you search, horizontal scroll on phones.

## Goal

One `DataTable` used by every table in both apps, identical file in each app (same pattern as the auth
components), with good pagination, filtering and a phone layout, in EazyBuka styling (#FFDB58).

## DataTable API (backwards compatible)

Existing props keep working: `data`, `columns`, `searchPlaceholder`, `pageSize`, `enableActions`,
`actionMenuItems`, `onView`, `className`. New, all optional:

- `filters`: `{ columnId, title, options: { label, value, icon? }[] }[]`, multi-select filter
  buttons (popover with checkboxes and per-option counts, selected values shown as chips on the button).
- `toolbar`: extra controls slot (e.g. wallet "Top up", products "Add product").
- `onRowClick(row)`: whole row clickable (wallet opens the transaction sheet).
- `loading`: skeleton rows instead of the table.
- `emptyState`: `{ icon, title, description, action }` when there is no data at all; a separate
  "No results, Clear filters" state when filters/search hide everything.
- `pageSizeOptions` (default `[10, 20, 50]`).
- `mobileCard(row)`: optional custom phone card; default is an automatic stacked label/value card
  built from the column headers.
- `initialSorting`.

## Behaviour

- **Search**: debounced (200 ms) global search, clear (×) button.
- **Filters**: faceted multi-select per column, counts per option, "Reset" clears search + filters.
- **Sorting**: clickable headers with ↑/↓ state and `aria-sort`.
- **Pagination**: "Showing 11–20 of 57", rows-per-page select, first / prev / numbered pages with
  ellipsis (1 … 4 5 6 … 12) / next / last; on phones: prev, "Page 2 of 6", next. Goes back to page 1
  when search/filters/page size change; stays in range when data shrinks (live `onSnapshot` updates).
- **Phones (< 640px)**: rows render as cards (no sideways scrolling); desktop keeps the table.
- **Accessibility**: real `<table>` semantics on desktop, labelled controls, keyboard-reachable row
  click (Enter), focus rings.
- **StatusBadge**: one merged version (union of both apps' statuses, readable labels:
  `provider_en_route` → "Provider en route").

## Migrations

- user wallet → `DataTable` with columns Type / Description / Date / Amount / Status, filter
  "Direction" (credit/debit) + "Status", row click opens the existing detail sheet, empty state with
  "Top up now".
- provider products → `DataTable`, filter "Status" (active / draft / paused / out of stock / low stock),
  keeps existing row actions.
- Existing `DataTable` call sites: add `filters` where a status column exists (bookings, wallet,
  attendees: checked-in / not), default page size 10.

## Out of scope

Card grids (marketplace, courses, services, provider marketplace orders), server-side pagination
(all lists are already loaded with `onSnapshot`; revisit if a list grows past ~1,000 rows), admin app.

## Checks

`npx tsc -b`, `npm run lint` on touched files, `npm run build` in both apps, existing vitest; add
vitest tests for DataTable (search resets page, filter counts, pagination range text, empty vs
no-results state).
