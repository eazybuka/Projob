import { useMemo } from "react";
import { createColumnHelper } from "@tanstack/react-table";
import type {ServicesProps, EventProps , ConsultationProps } from "../../interfaces/interfaces.ts";
import {StatusBadge} from "@/components/ui/table.tsx";

const columnHelperServices = createColumnHelper<ServicesProps>();
const columnHelperEvent =  createColumnHelper<EventProps>();
const columnHelperConsultation =  createColumnHelper<ConsultationProps>();
// const columnHelperWallet =  createColumnHelper<WalletProps>();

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
        columnHelperServices.accessor((row) => row.service?.serviceName, {
            id: 'serviceName',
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






export const useEventColumns = () => {
    return useMemo(() => [
        columnHelperEvent.accessor('image', {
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

        columnHelperEvent.accessor('eventName', {
            header: 'Event Name',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),



        columnHelperEvent.accessor('ticketId', {
            header: 'Ticket Id',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),


        columnHelperEvent.accessor('Address', {
            header: 'Address',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),


        columnHelperEvent.accessor('NumberOfTicket', {
            header: 'Ticket Number',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),


        columnHelperEvent.accessor('date', {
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
        columnHelperEvent.accessor('time', {
            header: 'Time',
            cell: (info) => (
                <div className="text-gray-600 font-mono">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),
        columnHelperEvent.accessor('duration', {
            header: 'Duration',
            cell: (info) => (
                <div className="text-gray-600 font-mono">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
            filterFn: 'equals',
        }),
    ], []);
};



export const useConsultationColumns = () => {
    return useMemo(() => [


        columnHelperConsultation.accessor('consultationName', {
            header: 'Consultation Name',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),



        columnHelperConsultation.accessor('mode', {
            header: 'Mode',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),


        columnHelperConsultation.accessor('duration', {
            header: 'Duration',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
            enableSorting: true,
        }),




        columnHelperConsultation.accessor('date', {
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
        columnHelperConsultation.accessor('time', {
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






