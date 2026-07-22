import { useState, useEffect } from 'react';
import {
    subscribeToServiceProvider,
    subscribeToIncomingBookings,
    subscribeToUpcomingBookings,
    updateBookingStatus as updateBookingStatusService,
} from '@/services/services.tsx';
import type { Service, Booking } from "../../interfaces/interfaces.ts";

export const useServiceProvider = (providerId: string) => {
    const [service, setService] = useState<Service | null>(null);
    const [incomingBookings, setIncomingBookings] = useState<Booking[]>([]);
    const [upcomingBookings, setUpcomingBookings] = useState<Booking[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!providerId) {
            setLoading(false);
            return;
        }

        let unsubscribeService: (() => void) | undefined;
        let unsubscribeIncoming: (() => void) | undefined;
        let unsubscribeUpcoming: (() => void) | undefined;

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
                console.log('✅ Incoming bookings updated:', bookings);
                setIncomingBookings(bookings);
            },
            (err) => {
                console.error('❌ Error fetching incoming bookings:', err);
                setError(err.message);
            }
        );

        // Subscribe to upcoming bookings (accepted status)

        unsubscribeUpcoming = subscribeToUpcomingBookings(
            providerId,
            (bookings) => {
                console.log('✅ Upcoming bookings updated:', bookings);
                setUpcomingBookings(bookings);
            },
            (err) => {
                console.error('❌ Error fetching upcoming bookings:', err);
            }
        );

        // Cleanup all subscriptions
        return () => {
            if (unsubscribeService) unsubscribeService();
            if (unsubscribeIncoming) unsubscribeIncoming();
            if (unsubscribeUpcoming) unsubscribeUpcoming();
        };
    }, [providerId]);

    return {
        service,
        incomingBookings,
        upcomingBookings,
        loading,
        error
    };
};

export { updateBookingStatusService as updateBookingStatus };