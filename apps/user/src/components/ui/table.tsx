// Shared DataTable + StatusBadge. This file is kept IDENTICAL in apps/user and
// apps/provider (src/components/ui/table.tsx): change both together.
import { useEffect, useMemo, useState, type ReactNode, type KeyboardEvent } from "react";
import {
    useReactTable,
    getCoreRowModel,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    flexRender,
    type ColumnDef,
    type Row,
    type RowData,
    type SortingState,
} from "@tanstack/react-table";
import {
    ArrowDown,
    ArrowUp,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    ChevronsUpDown,
    Eye,
    ListFilter,
    MoreHorizontal,
    Search,
    SearchX,
    Inbox,
    X,
} from "lucide-react";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

declare module "@tanstack/react-table" {
    // Generic parameters must match tanstack's declaration to merge.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    interface ColumnMeta<TData extends RowData, TValue> {
        /** Extra classes for this column's cells. */
        className?: string;
        /** Right-align numbers and amounts. */
        align?: "left" | "right" | "center";
        /** Let long text wrap instead of truncating. */
        wrap?: boolean;
        /** Label on the phone card when the header isn't plain text. */
        mobileLabel?: string;
        /** Leave this column out of the phone card. */
        hideOnMobile?: boolean;
    }
}

// ── StatusBadge ─────────────────────────────────────────────────────────────

const STATUS_STYLES: Record<string, string> = {
    completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
    approved: "bg-emerald-100 text-emerald-800 border-emerald-300 font-semibold",
    passed: "bg-emerald-50 text-emerald-700 border-emerald-200",
    success: "bg-emerald-50 text-emerald-700 border-emerald-200",
    successful: "bg-emerald-50 text-emerald-700 border-emerald-200",
    active: "bg-emerald-50 text-emerald-700 border-emerald-200",
    paid: "bg-emerald-50 text-emerald-700 border-emerald-200",
    confirmed: "bg-amber-50 text-amber-800 border-amber-200",
    pending: "bg-yellow-50 text-yellow-800 border-yellow-200",
    processing: "bg-yellow-50 text-yellow-800 border-yellow-200",
    ungraded: "bg-yellow-50 text-yellow-800 border-yellow-200",
    draft: "bg-slate-100 text-slate-700 border-slate-200",
    paused: "bg-slate-100 text-slate-700 border-slate-200",
    provider_en_route: "bg-blue-50 text-blue-700 border-blue-200",
    service_started: "bg-purple-50 text-purple-700 border-purple-200",
    refunded: "bg-slate-100 text-slate-700 border-slate-300",
    reversed: "bg-slate-100 text-slate-700 border-slate-300",
    cancelled: "bg-gray-100 text-gray-600 border-gray-200",
    failed: "bg-red-50 text-red-700 border-red-200",
    out_of_stock: "bg-red-50 text-red-700 border-red-200",
    disputed: "bg-rose-100 text-rose-800 border-rose-300 font-semibold",
};

const STATUS_LABELS: Record<string, string> = {
    provider_en_route: "En route",
    service_started: "In progress",
    out_of_stock: "Out of stock",
};

/** Human label for a status value, e.g. "provider_en_route" → "En route". */
function statusLabel(status: string): string {
    const key = (status || "").toLowerCase();
    const text = STATUS_LABELS[key] ?? (status || "unknown").replace(/_/g, " ");
    return text.charAt(0).toUpperCase() + text.slice(1);
}

export const StatusBadge = ({ status }: { status: string }) => {
    const key = (status || "").toLowerCase();
    const label = statusLabel(status);
    return (
        <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap capitalize ${
                STATUS_STYLES[key] ?? "bg-gray-100 text-gray-700 border-gray-200"
            }`}
        >
            {key === "disputed" && <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" aria-hidden />}
            {label}
        </span>
    );
};

// ── DataTable ───────────────────────────────────────────────────────────────

export interface ActionMenuItem<T> {
    label: string;
    icon?: ReactNode;
    onClick: (row: T) => void;
    variant?: "default" | "destructive";
}

export interface DataTableFilterOption {
    label: string;
    value: string;
    icon?: ReactNode;
}

export interface DataTableFilter<T> {
    /** Unique key for this filter. */
    id: string;
    /** Button label, e.g. "Status". */
    title: string;
    /** Options to offer; when left out they are built from the values in the data. */
    options?: DataTableFilterOption[];
    /** The value(s) of a row for this filter; a row matches if any selected option equals one of them. */
    getValue: (row: T) => string | string[] | null | undefined;
}

export interface DataTableEmptyState {
    icon?: ReactNode;
    title: string;
    description?: string;
    action?: ReactNode;
}

interface DataTableProps<T> {
    data: T[];
    // Each column carries its own value type, so a shared array is heterogeneous;
    // tanstack's ColumnDef is invariant in its value generic, so `unknown` would
    // reject every real column set. `any` mirrors shadcn's own DataTable.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    columns: ColumnDef<T, any>[];
    searchPlaceholder?: string;
    /** Hide the search box (e.g. very short lists). */
    searchable?: boolean;
    pageSize?: number;
    pageSizeOptions?: number[];
    filters?: DataTableFilter<T>[];
    /** Controlled filter selection ({ filterId: [values] }), for pages that set filters from outside the table. */
    filterValues?: Record<string, string[]>;
    onFilterValuesChange?: (values: Record<string, string[]>) => void;
    /** Extra controls shown at the right of the toolbar. */
    toolbar?: ReactNode;
    onRowClick?: (row: T) => void;
    loading?: boolean;
    emptyState?: DataTableEmptyState;
    /** Custom phone card; the default stacks each column's label and value. */
    mobileCard?: (row: T) => ReactNode;
    initialSorting?: SortingState;
    getRowId?: (row: T, index: number) => string;
    className?: string;
    enableActions?: boolean;
    actionMenuItems?: ActionMenuItem<T>[];
    onView?: (row: T) => void;
}

/** Page buttons to show: all pages when few, else first, last and a window around the current one. */
function pageItems(current: number, count: number): (number | "gap")[] {
    if (count <= 7) return Array.from({ length: count }, (_, i) => i);
    const items: (number | "gap")[] = [0];
    const start = Math.max(1, Math.min(current - 1, count - 4));
    const end = Math.min(count - 2, Math.max(current + 1, 3));
    if (start > 1) items.push("gap");
    for (let i = start; i <= end; i++) items.push(i);
    if (end < count - 2) items.push("gap");
    items.push(count - 1);
    return items;
}

function matchesValue(value: string | string[] | null | undefined, selected: Set<string>): boolean {
    if (value == null) return false;
    return Array.isArray(value) ? value.some((v) => selected.has(v)) : selected.has(value);
}

function FacetFilter<T>({
    filter,
    selected,
    counts,
    onChange,
}: {
    filter: DataTableFilter<T> & { options: DataTableFilterOption[] };
    selected: Set<string>;
    counts: Map<string, number>;
    onChange: (next: Set<string>) => void;
}) {
    const toggle = (value: string) => {
        const next = new Set(selected);
        if (next.has(value)) next.delete(value);
        else next.add(value);
        onChange(next);
    };
    const chosen = filter.options.filter((o) => selected.has(o.value));

    return (
        <Popover>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label={`Filter by ${filter.title}${chosen.length ? ` (${chosen.map((o) => o.label).join(", ")})` : ""}`}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                        selected.size
                            ? "border-amber-300 bg-amber-50 text-amber-900"
                            : "border-dashed border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
                    }`}
                >
                    <ListFilter className="w-3.5 h-3.5" />
                    <span>{filter.title}</span>
                    {chosen.length > 0 && (
                        <>
                            <span className="mx-0.5 h-4 w-px bg-amber-300" aria-hidden />
                            {chosen.length > 2 ? (
                                <span className="rounded bg-[#FFDB58] px-1.5 py-0.5 text-[10px] font-bold text-gray-900">
                                    {chosen.length} selected
                                </span>
                            ) : (
                                chosen.map((o) => (
                                    <span key={o.value} className="rounded bg-[#FFDB58] px-1.5 py-0.5 text-[10px] font-bold text-gray-900">
                                        {o.label}
                                    </span>
                                ))
                            )}
                        </>
                    )}
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-56 p-1.5">
                <div className="px-2 py-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">{filter.title}</div>
                <div className="max-h-64 overflow-y-auto">
                    {filter.options.map((option) => {
                        const checked = selected.has(option.value);
                        return (
                            <label
                                key={option.value}
                                className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-gray-700 hover:bg-amber-50"
                            >
                                <Checkbox
                                    checked={checked}
                                    onCheckedChange={() => toggle(option.value)}
                                    className="data-[state=checked]:bg-amber-500 data-[state=checked]:border-amber-500"
                                />
                                {option.icon && <span className="text-gray-400">{option.icon}</span>}
                                <span className="flex-1 truncate">{option.label}</span>
                                <span className="text-xs tabular-nums text-gray-400">{counts.get(option.value) ?? 0}</span>
                            </label>
                        );
                    })}
                </div>
                {selected.size > 0 && (
                    <button
                        type="button"
                        onClick={() => onChange(new Set())}
                        className="mt-1 w-full rounded-md border-t border-gray-100 px-2 py-1.5 text-center text-xs font-semibold text-gray-600 hover:bg-gray-50 cursor-pointer"
                    >
                        Clear filter
                    </button>
                )}
            </PopoverContent>
        </Popover>
    );
}

export const DataTable = <T,>({
    data,
    columns,
    searchPlaceholder = "Search...",
    searchable = true,
    pageSize = 10,
    pageSizeOptions = [10, 20, 50],
    filters = [],
    filterValues,
    onFilterValuesChange,
    toolbar,
    onRowClick,
    loading = false,
    emptyState,
    mobileCard,
    initialSorting = [],
    getRowId,
    className = "",
    enableActions = false,
    actionMenuItems = [],
    onView,
}: DataTableProps<T>) => {
    const [searchInput, setSearchInput] = useState("");
    const [globalFilter, setGlobalFilter] = useState("");
    const [sorting, setSorting] = useState<SortingState>(initialSorting);
    const [pagination, setPagination] = useState({ pageIndex: 0, pageSize });
    const [internalSelected, setInternalSelected] = useState<Record<string, Set<string>>>({});
    const controlled = filterValues !== undefined;
    const selectedKey = controlled
        ? JSON.stringify(Object.entries(filterValues).map(([k, v]) => [k, [...v].sort()]).sort())
        : "";
    const selected = useMemo<Record<string, Set<string>>>(
        () => (controlled ? Object.fromEntries(Object.entries(filterValues).map(([k, v]) => [k, new Set(v)])) : internalSelected),
        // selectedKey stands in for filterValues, which callers often rebuild every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [controlled, selectedKey, internalSelected]
    );
    const setSelected = (update: (prev: Record<string, Set<string>>) => Record<string, Set<string>>) => {
        const next = update(selected);
        if (controlled) {
            onFilterValuesChange?.(Object.fromEntries(Object.entries(next).map(([k, v]) => [k, [...v]])));
        } else {
            setInternalSelected(next);
        }
    };

    // Debounce typing so big lists don't re-filter on every keystroke.
    useEffect(() => {
        const t = setTimeout(() => setGlobalFilter(searchInput.trim()), 200);
        return () => clearTimeout(t);
    }, [searchInput]);

    // New search or filters: back to the first page.
    useEffect(() => {
        setPagination((p) => (p.pageIndex === 0 ? p : { ...p, pageIndex: 0 }));
    }, [globalFilter, selected]);

    const activeFilters = filters.filter((f) => selected[f.id]?.size);

    // Filters without explicit options offer the values present in the data.
    const resolvedFilters = useMemo(
        () =>
            filters.map((f) => {
                if (f.options) return { ...f, options: f.options };
                const values = new Set<string>();
                for (const row of data) {
                    const v = f.getValue(row);
                    for (const value of Array.isArray(v) ? v : v == null || v === "" ? [] : [v]) values.add(value);
                }
                const options = [...values].sort().map((value) => ({ value, label: statusLabel(value) }));
                return { ...f, options };
            }),
        [filters, data]
    );

    const filteredData = useMemo(() => {
        if (!activeFilters.length) return data;
        return data.filter((row) => activeFilters.every((f) => matchesValue(f.getValue(row), selected[f.id])));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data, selected, filters]);

    // Per-option counts, each against the rows the *other* filters leave.
    const facetCounts = useMemo(() => {
        const result: Record<string, Map<string, number>> = {};
        for (const f of filters) {
            const others = filters.filter((o) => o.id !== f.id && selected[o.id]?.size);
            const counts = new Map<string, number>();
            for (const row of data) {
                if (!others.every((o) => matchesValue(o.getValue(row), selected[o.id]))) continue;
                const v = f.getValue(row);
                for (const value of Array.isArray(v) ? v : v == null ? [] : [v]) {
                    counts.set(value, (counts.get(value) ?? 0) + 1);
                }
            }
            result[f.id] = counts;
        }
        return result;
    }, [data, filters, selected]);

    const allActionItems: ActionMenuItem<T>[] = [
        ...(onView ? [{ label: "View details", icon: <Eye className="w-4 h-4" />, onClick: onView }] : []),
        ...actionMenuItems,
    ];

    const renderActions = (row: T) => (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    onClick={(e) => e.stopPropagation()}
                    className="h-8 w-8 rounded-md flex items-center justify-center text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors cursor-pointer"
                >
                    <span className="sr-only">Open actions</span>
                    <MoreHorizontal className="h-4.5 w-4.5" />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48" onClick={(e) => e.stopPropagation()}>
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {allActionItems.map((item, index) => (
                    <DropdownMenuItem
                        key={index}
                        onClick={() => item.onClick(row)}
                        className={`cursor-pointer ${item.variant === "destructive" ? "text-red-600 focus:text-red-600 focus:bg-red-50" : ""}`}
                    >
                        {item.icon && <span className="mr-2">{item.icon}</span>}
                        {item.label}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );

    const showActions = enableActions && allActionItems.length > 0;
    const tableColumns: ColumnDef<T, unknown>[] = showActions
        ? [
              ...columns,
              {
                  id: "actions",
                  header: "",
                  cell: ({ row }: { row: Row<T> }) => <div className="flex justify-end">{renderActions(row.original)}</div>,
                  enableSorting: false,
                  enableGlobalFilter: false,
                  meta: { align: "right", hideOnMobile: true },
              },
          ]
        : columns;

    const table = useReactTable({
        data: filteredData,
        columns: tableColumns,
        state: { globalFilter, sorting, pagination },
        onGlobalFilterChange: setGlobalFilter,
        onSortingChange: setSorting,
        onPaginationChange: setPagination,
        // Live onSnapshot updates must not throw the user back to page 1.
        autoResetPageIndex: false,
        getRowId,
        getCoreRowModel: getCoreRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getSortedRowModel: getSortedRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
    });

    const total = table.getFilteredRowModel().rows.length;
    const pageCount = Math.max(1, table.getPageCount());
    const { pageIndex } = pagination;

    // Keep the page in range when rows disappear (deleted, or filtered live).
    useEffect(() => {
        if (pageIndex > pageCount - 1) {
            setPagination((p) => ({ ...p, pageIndex: pageCount - 1 }));
        }
    }, [pageIndex, pageCount]);

    const rows = table.getRowModel().rows;
    const hasQuery = !!globalFilter || activeFilters.length > 0;

    const resetAll = () => {
        setSearchInput("");
        setGlobalFilter("");
        setSelected(() => ({}));
    };

    // Table rows keep their "row" role (a role="button" <tr> would break the
    // table for screen readers); phone cards are announced as buttons.
    const rowProps = (row: Row<T>, asButton = false) =>
        onRowClick
            ? {
                  ...(asButton ? { role: "button" as const } : {}),
                  tabIndex: 0,
                  onClick: () => onRowClick(row.original),
                  onKeyDown: (e: KeyboardEvent) => {
                      if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onRowClick(row.original);
                      }
                  },
              }
            : {};

    const alignClass = (align?: "left" | "right" | "center") =>
        align === "right" ? "text-right justify-end" : align === "center" ? "text-center justify-center" : "text-left";

    const headerLabel = (header: unknown, fallback: string) => (typeof header === "string" && header.trim() ? header : fallback);

    const showToolbar = searchable || filters.length > 0 || !!toolbar;

    return (
        <div className={`w-full max-w-full ${className}`}>
            <div className="bg-white rounded-2xl border border-gray-200/90 shadow-xs overflow-hidden">
                {showToolbar && (
                    <div className="flex flex-col gap-3 p-3 sm:p-4 border-b border-gray-100 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex flex-1 flex-wrap items-center gap-2">
                            {searchable && (
                                <div className="relative w-full sm:w-72">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                                    <input
                                        type="search"
                                        value={searchInput}
                                        onChange={(e) => setSearchInput(e.target.value)}
                                        placeholder={searchPlaceholder}
                                        aria-label={searchPlaceholder}
                                        className="h-9 w-full rounded-lg border border-gray-200 bg-white pl-9 pr-8 text-sm outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-300/40 [&::-webkit-search-cancel-button]:hidden"
                                    />
                                    {searchInput && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchInput("")}
                                            aria-label="Clear search"
                                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 hover:text-gray-700 cursor-pointer"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                            )}
                            {resolvedFilters.filter((f) => f.options.length > 1 || selected[f.id]?.size).map((f) => (
                                <FacetFilter
                                    key={f.id}
                                    filter={f}
                                    selected={selected[f.id] ?? new Set()}
                                    counts={facetCounts[f.id] ?? new Map()}
                                    onChange={(next) => setSelected((s) => ({ ...s, [f.id]: next }))}
                                />
                            ))}
                            {hasQuery && (
                                <button
                                    type="button"
                                    onClick={resetAll}
                                    className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-gray-500 hover:bg-gray-100 hover:text-gray-900 cursor-pointer"
                                >
                                    Reset
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>
                        {toolbar && <div className="flex shrink-0 items-center gap-2">{toolbar}</div>}
                    </div>
                )}

                {loading ? (
                    <div className="p-4 space-y-3" aria-busy="true">
                        {Array.from({ length: 5 }, (_, i) => (
                            <Skeleton key={i} className="h-10 w-full rounded-lg" />
                        ))}
                    </div>
                ) : data.length === 0 ? (
                    <div className="px-6 py-14 text-center">
                        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-500">
                            {emptyState?.icon ?? <Inbox className="w-5 h-5" />}
                        </div>
                        <h3 className="text-sm font-semibold text-gray-900">{emptyState?.title ?? "Nothing here yet"}</h3>
                        {emptyState?.description && (
                            <p className="mx-auto mt-1 max-w-sm text-xs text-gray-500">{emptyState.description}</p>
                        )}
                        {emptyState?.action && <div className="mt-4 flex justify-center">{emptyState.action}</div>}
                    </div>
                ) : total === 0 ? (
                    <div className="px-6 py-14 text-center">
                        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-400">
                            <SearchX className="w-5 h-5" />
                        </div>
                        <h3 className="text-sm font-semibold text-gray-900">No results</h3>
                        <p className="mx-auto mt-1 max-w-sm text-xs text-gray-500">Nothing matches your search or filters.</p>
                        <button
                            type="button"
                            onClick={resetAll}
                            className="mt-4 rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 cursor-pointer"
                        >
                            Clear search and filters
                        </button>
                    </div>
                ) : (
                    <>
                        {/* Phones: cards */}
                        <ul className="divide-y divide-gray-100 sm:hidden">
                            {rows.map((row) => (
                                <li
                                    key={row.id}
                                    {...rowProps(row, true)}
                                    className={`relative px-4 py-3.5 ${onRowClick ? "cursor-pointer active:bg-amber-50/60 focus:outline-none focus-visible:bg-amber-50" : ""}`}
                                >
                                    {showActions && <div className="absolute right-2 top-2">{renderActions(row.original)}</div>}
                                    {mobileCard ? (
                                        mobileCard(row.original)
                                    ) : (
                                        <dl className={`grid grid-cols-[minmax(0,40%)_1fr] gap-x-3 gap-y-1.5 text-sm ${showActions ? "pr-8" : ""}`}>
                                            {row.getVisibleCells()
                                                .filter((cell) => !cell.column.columnDef.meta?.hideOnMobile)
                                                .map((cell) => {
                                                    const meta = cell.column.columnDef.meta;
                                                    const label = meta?.mobileLabel ?? headerLabel(cell.column.columnDef.header, "");
                                                    return (
                                                        <div key={cell.id} className="contents">
                                                            <dt className="truncate text-xs font-medium text-gray-500 self-center">{label}</dt>
                                                            <dd className="min-w-0 break-words text-gray-900">
                                                                {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                                            </dd>
                                                        </div>
                                                    );
                                                })}
                                        </dl>
                                    )}
                                </li>
                            ))}
                        </ul>

                        {/* Tablets and up: table */}
                        <div className="hidden sm:block overflow-x-auto">
                            <table className="min-w-full text-sm">
                                <thead className="bg-gray-50/80">
                                    {table.getHeaderGroups().map((headerGroup) => (
                                        <tr key={headerGroup.id} className="border-b border-gray-100">
                                            {headerGroup.headers.map((header) => {
                                                const canSort = header.column.getCanSort();
                                                const sorted = header.column.getIsSorted();
                                                const meta = header.column.columnDef.meta;
                                                return (
                                                    <th
                                                        key={header.id}
                                                        scope="col"
                                                        aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                                                        className={`px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-gray-500 whitespace-nowrap ${alignClass(meta?.align)}`}
                                                    >
                                                        {header.isPlaceholder ? null : canSort ? (
                                                            <button
                                                                type="button"
                                                                onClick={header.column.getToggleSortingHandler()}
                                                                className={`inline-flex items-center gap-1 uppercase tracking-wider hover:text-gray-900 cursor-pointer ${sorted ? "text-gray-900" : ""}`}
                                                            >
                                                                {flexRender(header.column.columnDef.header, header.getContext())}
                                                                {sorted === "asc" ? (
                                                                    <ArrowUp className="w-3 h-3" />
                                                                ) : sorted === "desc" ? (
                                                                    <ArrowDown className="w-3 h-3" />
                                                                ) : (
                                                                    <ChevronsUpDown className="w-3 h-3 opacity-40" />
                                                                )}
                                                            </button>
                                                        ) : (
                                                            flexRender(header.column.columnDef.header, header.getContext())
                                                        )}
                                                    </th>
                                                );
                                            })}
                                        </tr>
                                    ))}
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {rows.map((row) => (
                                        <tr
                                            key={row.id}
                                            {...rowProps(row)}
                                            className={`transition-colors hover:bg-amber-50/40 ${onRowClick ? "cursor-pointer focus:outline-none focus-visible:bg-amber-50" : ""}`}
                                        >
                                            {row.getVisibleCells().map((cell) => {
                                                const meta = cell.column.columnDef.meta;
                                                return (
                                                    <td
                                                        key={cell.id}
                                                        className={`px-4 py-3 text-gray-900 ${meta?.wrap ? "" : "whitespace-nowrap max-w-[260px] truncate"} ${alignClass(meta?.align)} ${meta?.className ?? ""}`}
                                                    >
                                                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                                    </td>
                                                );
                                            })}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </>
                )}

                {!loading && (
                    <TablePagination
                        pageIndex={pageIndex}
                        pageCount={pageCount}
                        pageSize={pagination.pageSize}
                        total={total}
                        pageSizeOptions={pageSizeOptions}
                        onPageChange={(i) => table.setPageIndex(i)}
                        onPageSizeChange={(n) => setPagination({ pageIndex: 0, pageSize: n })}
                    />
                )}
            </div>
        </div>
    );
};

export interface TablePaginationProps {
    /** Zero-based current page. */
    pageIndex: number;
    pageCount: number;
    pageSize: number;
    /** Items across all pages. */
    total: number;
    pageSizeOptions?: number[];
    onPageChange: (pageIndex: number) => void;
    onPageSizeChange: (pageSize: number) => void;
    className?: string;
}

/**
 * The "Showing 1–10 of 34" bar with page controls. DataTable renders it, and
 * card lists use it with usePagination (src/hooks/use-pagination.ts).
 */
export function TablePagination({
    pageIndex,
    pageCount,
    pageSize,
    total,
    pageSizeOptions = [10, 20, 50],
    onPageChange,
    onPageSizeChange,
    className = "",
}: TablePaginationProps) {
    if (total === 0) return null;
    const from = pageIndex * pageSize + 1;
    const to = Math.min(total, (pageIndex + 1) * pageSize);
    const canPrev = pageIndex > 0;
    const canNext = pageIndex < pageCount - 1;

    return (
        <div className={`flex flex-col gap-3 border-t border-gray-100 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4 ${className}`}>
            <div className="flex items-center justify-between gap-3 text-xs text-gray-500 sm:justify-start">
                <span>
                    Showing <span className="font-semibold text-gray-900">{from}–{to}</span> of{" "}
                    <span className="font-semibold text-gray-900">{total}</span>
                </span>
                {total > Math.min(...pageSizeOptions) && (
                    <label className="flex items-center gap-2">
                        <span className="hidden sm:inline">Rows</span>
                        <Select
                            value={String(pageSize)}
                            onValueChange={(v) => onPageSizeChange(Number(v))}
                        >
                            <SelectTrigger className="h-8 w-[72px] text-xs" aria-label="Rows per page">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {pageSizeOptions.map((n) => (
                                    <SelectItem key={n} value={String(n)} className="text-xs">
                                        {n}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </label>
                )}
            </div>

            {pageCount > 1 && (
                <nav className="flex items-center justify-between gap-1 sm:justify-end" aria-label="Pagination">
                    <PageButton label="First page" onClick={() => onPageChange(0)} disabled={!canPrev} className="hidden sm:inline-flex">
                        <ChevronsLeft className="w-4 h-4" />
                    </PageButton>
                    <PageButton label="Previous page" onClick={() => onPageChange(pageIndex - 1)} disabled={!canPrev}>
                        <ChevronLeft className="w-4 h-4" />
                        <span className="sm:hidden text-xs font-semibold">Prev</span>
                    </PageButton>

                    <span className="sm:hidden text-xs text-gray-600">
                        Page <span className="font-semibold text-gray-900">{pageIndex + 1}</span> of {pageCount}
                    </span>

                    <div className="hidden sm:flex items-center gap-1">
                        {pageItems(pageIndex, pageCount).map((item, i) =>
                            item === "gap" ? (
                                <span key={`gap-${i}`} className="w-6 text-center text-xs text-gray-400">…</span>
                            ) : (
                                <button
                                    key={item}
                                    type="button"
                                    onClick={() => onPageChange(item)}
                                    aria-current={item === pageIndex ? "page" : undefined}
                                    className={`h-8 min-w-8 rounded-lg px-2 text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                                        item === pageIndex
                                            ? "bg-[#FFDB58] text-gray-950 shadow-xs"
                                            : "text-gray-600 hover:bg-gray-100"
                                    }`}
                                >
                                    {item + 1}
                                </button>
                            )
                        )}
                    </div>

                    <PageButton label="Next page" onClick={() => onPageChange(pageIndex + 1)} disabled={!canNext}>
                        <span className="sm:hidden text-xs font-semibold">Next</span>
                        <ChevronRight className="w-4 h-4" />
                    </PageButton>
                    <PageButton label="Last page" onClick={() => onPageChange(pageCount - 1)} disabled={!canNext} className="hidden sm:inline-flex">
                        <ChevronsRight className="w-4 h-4" />
                    </PageButton>
                </nav>
            )}
        </div>
    );
}

function PageButton({
    label,
    onClick,
    disabled,
    className = "",
    children,
}: {
    label: string;
    onClick: () => void;
    disabled: boolean;
    className?: string;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border border-gray-200 bg-white px-2 text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${className}`}
        >
            {children}
        </button>
    );
}
