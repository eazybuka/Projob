import { useState, useEffect } from 'react';
import {
    subscribeToServiceProvider,
    subscribeToIncomingBookings,
    subscribeToAwaitingPaymentBookings,
    subscribeToProviderOrders,
    updateBookingStatus as updateBookingStatusService,
} from '@/services/services.tsx';
import type { Service, Booking } from "../../interfaces/interfaces.ts";
import type { Order } from '@/pages/bookings/bookings.tsx';

export const useServiceProvider = (providerId: string) => {
    const [service, setService] = useState<Service | null>(null);
    const [incomingBookings, setIncomingBookings] = useState<Booking[]>([]);
    // Accepted but not yet paid — shown in a read-only "Awaiting payment" strip.
    const [awaitingPaymentBookings, setAwaitingPaymentBookings] = useState<Booking[]>([]);
    // Paid, confirmed jobs sourced from the orders collection — the real "Upcoming".
    const [upcomingOrders, setUpcomingOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!providerId) {
            setLoading(false);
            return;
        }

        let unsubscribeService: (() => void) | undefined;
        let unsubscribeIncoming: (() => void) | undefined;
        let unsubscribeAwaiting: (() => void) | undefined;
        let unsubscribeOrders: (() => void) | undefined;

        // Subscribe to service provider document
        unsubscribeService = subscribeToServiceProvider(
            providerId,
            (data) => {
                if (data) {
                    setService(data);
                } else {
                    setService(null);
                }
                setLoading(false);
            },
            (err) => {
                setError(err.message);
                setLoading(false);
            }
        );

        // Subscribe to incoming bookings (pending status)
        unsubscribeIncoming = subscribeToIncomingBookings(
            providerId,
            (bookings) => {
                setIncomingBookings(bookings);
            },
            (err) => {
                console.error('❌ Error fetching incoming bookings:', err);
                setError(err.message);
            }
        );

        // Subscribe to accepted-but-unpaid bookings (awaiting the user's payment)
        unsubscribeAwaiting = subscribeToAwaitingPaymentBookings(
            providerId,
            (bookings) => {
                setAwaitingPaymentBookings(bookings);
            },
            (err) => {
                console.error('❌ Error fetching awaiting-payment bookings:', err);
            }
        );

        // Subscribe to paid, confirmed jobs from the orders collection (Upcoming)
        unsubscribeOrders = subscribeToProviderOrders(
            providerId,
            (orders) => {
                setUpcomingOrders(orders);
            },
            (err) => {
                console.error('❌ Error fetching provider orders:', err);
            }
        );

        // Cleanup all subscriptions
        return () => {
            if (unsubscribeService) unsubscribeService();
            if (unsubscribeIncoming) unsubscribeIncoming();
            if (unsubscribeAwaiting) unsubscribeAwaiting();
            if (unsubscribeOrders) unsubscribeOrders();
        };
    }, [providerId]);

    return {
        service,
        incomingBookings,
        awaitingPaymentBookings,
        upcomingOrders,
        loading,
        error
    };
};

export { updateBookingStatusService as updateBookingStatus };
