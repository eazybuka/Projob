import { useState } from 'react';
import {
    useReactTable,
    getCoreRowModel,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    flexRender,
    type ColumnDef,
} from '@tanstack/react-table';
import { ChevronLeft, ChevronRight, Search, ArrowUpDown, MoreHorizontal, Eye } from 'lucide-react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export const StatusBadge = ({ status }: { status: string }) => {
    const s = (status || '').toLowerCase();
    const getStatusStyle = () => {
        switch (s) {
            case 'completed':
                return 'bg-emerald-50 text-emerald-700 border-emerald-200';
            case 'approved':
                return 'bg-emerald-100 text-emerald-800 border-emerald-300 font-semibold';
            case 'disputed':
                return 'bg-rose-100 text-rose-800 border-rose-300 font-semibold animate-pulse';
            case 'refunded':
                return 'bg-slate-100 text-slate-700 border-slate-300';
            case 'provider_en_route':
                return 'bg-blue-50 text-blue-700 border-blue-200';
            case 'service_started':
                return 'bg-purple-50 text-purple-700 border-purple-200';
            case 'confirmed':
                return 'bg-amber-50 text-amber-800 border-amber-200';
            case 'pending':
                return 'bg-yellow-100 text-yellow-800 border-yellow-200';
            case 'passed':
                return 'bg-green-100 text-green-800 border-green-200';
            case 'ungraded':
                return 'bg-yellow-100 text-yellow-800 border-yellow-200';
            case 'failed':
                return 'bg-red-100 text-red-800 border-red-200';
            default:
                return 'bg-gray-100 text-gray-800 border-gray-200';
        }
    };

    const formatLabel = () => {
        switch (s) {
            case 'provider_en_route':
                return 'En Route';
            case 'service_started':
                return 'In Progress';
            case 'disputed':
                return 'Disputed ⚠️';
            default:
                return status.replace(/_/g, ' ');
        }
    };

    return (
        <span className={`px-2.5 py-1 rounded-full text-xs font-medium border whitespace-nowrap capitalize inline-flex items-center gap-1 ${getStatusStyle()}`}>
            {formatLabel()}
        </span>
    );
};

interface ActionMenuItem<T> {
    label: string;
    icon?: React.ReactNode;
    onClick: (row: T) => void;
    variant?: 'default' | 'destructive';
}

interface DataTableProps<T> {
    data: T[];
    columns: ColumnDef<T, any>[];
    searchPlaceholder?: string;
    pageSize?: number;
    className?: string;
    enableActions?: boolean;
    actionMenuItems?: ActionMenuItem<T>[];
    onView?: (row: T) => void;
}

export const DataTable = <T,>({
                                  data,
                                  columns,
                                  searchPlaceholder = "Search...",
                                  pageSize = 5,
                                  className = "",
                                  enableActions = false,
                                  actionMenuItems = [],
                                  onView
                              }: DataTableProps<T>) => {
    const [globalFilter, setGlobalFilter] = useState('');
    const [sorting, setSorting] = useState<any[]>([]);

    // Create default action items if onView is provided
    const defaultActionItems: ActionMenuItem<T>[] = onView ? [
        {
            label: 'View Details',
            icon: <Eye className="w-4 h-4" />,
            onClick: onView
        }
    ] : [];

    const allActionItems = [...defaultActionItems, ...actionMenuItems];

    const columnsWithActions = enableActions ? [
        ...columns,
        {
            id: 'actions',
            header: '',
            cell: ({ row }: { row: any }) => (
                <div className="flex justify-end">
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button className="h-8 w-8 p-0 hover:bg-gray-100 rounded-md flex items-center justify-center transition-colors">
                                <span className="sr-only">Open menu</span>
                                <MoreHorizontal className="h-5 w-5" />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuLabel>Actions</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            {allActionItems.map((item, index) => (
                                <DropdownMenuItem
                                    key={index}
                                    onClick={() => item.onClick(row.original)}
                                    className={`cursor-pointer ${
                                        item.variant === 'destructive'
                                            ? 'text-red-600 focus:text-red-600 focus:bg-red-50'
                                            : ''
                                    }`}
                                >
                                    {item.icon && <span className="mr-2">{item.icon}</span>}
                                    {item.label}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            ),
            enableSorting: false,
            enableHiding: false,
            size: 50,
        }
    ] : columns;

    const table = useReactTable({
        data,
        columns: columnsWithActions,
        state: {
            globalFilter,
            sorting,
        },
        onGlobalFilterChange: setGlobalFilter,
        onSortingChange: setSorting,
        getCoreRowModel: getCoreRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        getSortedRowModel: getSortedRowModel(),
        initialState: {
            pagination: {
                pageSize,
            },
        },
    });

    return (
        <div className={`w-full max-w-full ${className}`}>
            <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
                {/* Search Bar */}
                <div className="p-4 border-b border-gray-200 bg-white">
                    <div className="relative max-w-sm">
                        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                        <input
                            type="text"
                            placeholder={searchPlaceholder}
                            value={globalFilter}
                            onChange={(e) => setGlobalFilter(e.target.value)}
                            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none text-sm"
                        />
                    </div>
                </div>

                {/* Table Container with Horizontal Scroll */}
                <div className="overflow-x-auto -webkit-overflow-scrolling-touch">
                    <div className="min-w-full inline-block align-middle">
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-gray-50">
                            {table.getHeaderGroups().map(headerGroup => (
                                <tr key={headerGroup.id}>
                                    {headerGroup.headers.map(header => (
                                        <th
                                            key={header.id}
                                            className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider whitespace-nowrap"
                                            style={{
                                                width: header.column.id === 'actions' ? '50px' : 'auto',
                                                minWidth: header.column.id === 'actions' ? '50px' : '120px'
                                            }}
                                        >
                                            <div
                                                className={`flex items-center space-x-1 ${
                                                    header.column.getCanSort() ? 'cursor-pointer select-none hover:text-gray-700' : ''
                                                }`}
                                                onClick={header.column.getToggleSortingHandler()}
                                            >
                                                    <span className="truncate">
                                                        {flexRender(header.column.columnDef.header, header.getContext())}
                                                    </span>
                                                {header.column.getCanSort() && (
                                                    <ArrowUpDown className="w-3 h-3 flex-shrink-0" />
                                                )}
                                            </div>
                                        </th>
                                    ))}
                                </tr>
                            ))}
                            </thead>
                            <tbody className="bg-white divide-y divide-gray-200">
                            {table.getRowModel().rows.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={columnsWithActions.length}
                                        className="px-4 py-8 text-center text-gray-500 text-sm"
                                    >
                                        No data found
                                    </td>
                                </tr>
                            ) : (
                                table.getRowModel().rows.map(row => (
                                    <tr key={row.id} className="hover:bg-gray-50 transition-colors">
                                        {row.getVisibleCells().map(cell => (
                                            <td
                                                key={cell.id}
                                                className="px-4 py-3 text-sm text-gray-900 whitespace-nowrap"
                                                style={{
                                                    maxWidth: cell.column.id === 'actions' ? '50px' : '200px'
                                                }}
                                            >
                                                <div className="truncate text-left">
                                                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                                </div>
                                            </td>
                                        ))}
                                    </tr>
                                ))
                            )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Pagination */}
                <div className="px-4 py-3 bg-white border-t border-gray-200">
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                        <div className="text-sm text-gray-700">
                            Showing {table.getRowModel().rows.length} of {table.getFilteredRowModel().rows.length} results
                        </div>

                        <div className="flex items-center space-x-2">
                            <button
                                onClick={() => table.previousPage()}
                                disabled={!table.getCanPreviousPage()}
                                className="px-3 py-1 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed flex items-center"
                            >
                                <ChevronLeft className="w-4 h-4 mr-1" />
                                <span className="hidden sm:inline">Previous</span>
                                <span className="sm:hidden">Prev</span>
                            </button>

                            {/* Page Numbers - Hide on very small screens */}
                            <div className="hidden sm:flex items-center space-x-1">
                                {Array.from({ length: Math.min(table.getPageCount(), 5) }, (_, i) => {
                                    const pageIndex = table.getState().pagination.pageIndex;
                                    const pageCount = table.getPageCount();

                                    let pageNumber;
                                    if (pageCount <= 5) {
                                        pageNumber = i;
                                    } else if (pageIndex < 3) {
                                        pageNumber = i;
                                    } else if (pageIndex >= pageCount - 3) {
                                        pageNumber = pageCount - 5 + i;
                                    } else {
                                        pageNumber = pageIndex - 2 + i;
                                    }

                                    return (
                                        <button
                                            key={pageNumber}
                                            onClick={() => table.setPageIndex(pageNumber)}
                                            className={`px-3 py-1 text-sm font-medium rounded ${
                                                pageIndex === pageNumber
                                                    ? 'bg-blue-600 text-white'
                                                    : 'text-gray-700 bg-white border border-gray-300 hover:bg-gray-50'
                                            }`}
                                        >
                                            {pageNumber + 1}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Current page indicator for mobile */}
                            <div className="sm:hidden text-sm text-gray-500">
                                {table.getState().pagination.pageIndex + 1} / {table.getPageCount()}
                            </div>

                            <button
                                onClick={() => table.nextPage()}
                                disabled={!table.getCanNextPage()}
                                className="px-3 py-1 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed flex items-center"
                            >
                                <span className="hidden sm:inline">Next</span>
                                <span className="sm:hidden">Next</span>
                                <ChevronRight className="w-4 h-4 ml-1" />
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};