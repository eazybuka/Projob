import { useMemo } from "react";
import { createColumnHelper } from "@tanstack/react-table";
import type {ServicesProps , WalletProps} from "../../../interfaces/interfaces.ts";
import {StatusBadge} from "@/components/ui/table.tsx";

const columnHelperServices = createColumnHelper<ServicesProps>();
const columnHelperConsultation =  createColumnHelper<ServicesProps>();
const columnHelperCourses =  createColumnHelper<ServicesProps>();
const columnHelperWallet =  createColumnHelper<WalletProps>();

/** "+₦1,500" → 1500, "-₦200" → -200. */
const signedAmount = (price: string) => {
    const n = Number(String(price).replace(/[^0-9.]/g, "")) || 0;
    return String(price).trim().startsWith("-") ? -n : n;
};

export const useServicesColumns = () => {
    return useMemo(() => [
        columnHelperServices.accessor('image', {
            header: ' ',
            cell: (info) => (
                <div className="flex justify-center">
                    <img
                        src={info.getValue()}
                        alt="Client"
                        className="object-cover rounded-full w-10 h-10"
                    />
                </div>
            ),
            enableSorting: false,
            size: 60,
        }),
        columnHelperServices.accessor('userName', {
            header: 'Client Name',
            cell: (info) => (
                <div className="font-semibold text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),
        columnHelperServices.accessor('service.serviceName', {
            header: 'Service Name',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),
        columnHelperServices.accessor('preferredDate', {
            header: 'Date',
            cell: (info) => (
                <div className="text-gray-600">
                    {new Date(info.getValue()).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric'
                    })}
                </div>
            ),
            enableSorting: true,
            sortingFn: 'datetime',
        }),
        columnHelperServices.accessor('preferredTime', {
            header: 'Time',
            cell: (info) => (
                <div className="text-gray-600 font-mono">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),
        columnHelperServices.accessor('orderStatus', {
            header: 'Status',
            cell: (info) => <StatusBadge status={info.getValue()} />,
            enableSorting: true,
            filterFn: 'equals',
        }),
    ], []);
};









export const useConsultationColumns = () => {
    return useMemo(() => [
        columnHelperConsultation.accessor('image', {
            header: ' ',
            cell: (info) => (
                <div className="flex justify-center">
                    <img
                        src={info.getValue()}
                        alt="Client"
                        className="object-cover rounded-full w-10 h-10"
                    />
                </div>
            ),
            enableSorting: false,
            size: 60,
        }),
        columnHelperConsultation.accessor('userName', {
            header: 'Client Name',
            cell: (info) => (
                <div className="font-semibold text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),
        columnHelperConsultation.accessor('service.serviceName', {
            header: 'Consultation Name',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),
        columnHelperConsultation.accessor('preferredDate', {
            header: 'Date',
            cell: (info) => (
                <div className="text-gray-600">
                    {new Date(info.getValue()).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric'
                    })}
                </div>
            ),
            enableSorting: true,
            sortingFn: 'datetime',
        }),
        columnHelperConsultation.accessor('preferredTime', {
            header: 'Time',
            cell: (info) => (
                <div className="text-gray-600 font-mono">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),
        columnHelperConsultation.accessor('orderStatus', {
            header: 'Status',
            cell: (info) => <StatusBadge status={info.getValue()} />,
            enableSorting: true,
            filterFn: 'equals',
        }),
    ], []);
};








export const useCoursesColumns = () => {
    return useMemo(() => [
        columnHelperCourses.accessor('image', {
            header: ' ',
            cell: (info) => (
                <div className="flex justify-center">
                    <img
                        src={info.getValue()}
                        alt="Client"
                        className="object-cover rounded-full w-10 h-10"
                    />
                </div>
            ),
            enableSorting: false,
            size: 60,
        }),
        columnHelperCourses.accessor('userName', {
            header: 'Client Name',
            cell: (info) => (
                <div className="font-semibold text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),
        columnHelperCourses.accessor('service.serviceName', {
            header: 'Course Name',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),

        columnHelperCourses.accessor('preferredDate', {
            header: 'Date',
            cell: (info) => (
                <div className="text-gray-600">
                    {new Date(info.getValue()).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric'
                    })}
                </div>
            ),
            enableSorting: true,
            sortingFn: 'datetime',
        }),
        columnHelperCourses.accessor('preferredTime', {
            header: 'Time',
            cell: (info) => (
                <div className="text-gray-600 font-mono">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),
        columnHelperCourses.accessor('orderStatus', {
            header: 'Status',
            cell: (info) => <StatusBadge status={info.getValue()} />,
            enableSorting: true,
            filterFn: 'equals',
        }),
    ], []);
};









export const useWalletColumns = () => {
    return useMemo(() => [

        columnHelperWallet.accessor('description', {
            header: 'Description',
            cell: (info) => (
                <div className="font-semibold text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),


        columnHelperWallet.accessor('date', {
            header: 'Date',
            cell: (info) => {
                const raw = info.getValue();
                const d = raw ? new Date(raw) : null;
                const formatted = d && !isNaN(d.getTime())
                    ? d.toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric'
                    })
                    : '—';
                return (
                    <div className="text-gray-600">
                        {formatted}
                    </div>
                );
            },
            enableSorting: true,
            sortingFn: 'datetime',
        }),
        columnHelperWallet.accessor('price', {
            header: 'Price' ,
            cell: (info) => (
                <div className="text-gray-600 font-mono">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
            // "+₦1,500" / "-₦200": sort by the signed number, not the text.
            sortingFn: (a, b) => signedAmount(a.original.price) - signedAmount(b.original.price),
            meta: { align: 'right' },
        }),

    ], []);
};











