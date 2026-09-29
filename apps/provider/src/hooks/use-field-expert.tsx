import { useState, useEffect } from 'react';
import {
  subscribeToFieldExpert

} from '@/services/services.tsx';
import type {FieldExpert, ConsultationBooking} from "../../interfaces/interfaces.ts";

import {
    subscribeToIncomingConsultations,
    subscribeToUpcomingConsultations,
    updateConsultationStatus as updateConsultationStatusService,
    acceptConsultationAndConfirm as acceptConsultationAndConfirmService,
    setConsultationAvailability as setConsultationAvailabilityService,
} from '@/services/services.tsx';
export const useFieldExpert = (providerId: string) => {
    const [fieldExpert, setFieldExpert] = useState<FieldExpert | null>(null);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [incomingConsultations, setIncomingConsultations] = useState<ConsultationBooking[]>([]);
    const [upcomingConsultations, setUpcomingConsultations] = useState<ConsultationBooking[]>([]);

    useEffect(() => {
        if (!providerId) {
            setLoading(false);
            return;
        }

        // Keep the unsubscribe handles local to this effect run. Hoisting them to
        // module scope (as this hook used to) shares them across every mounted
        // instance, so one unmount can drop another's listeners — the kind of
        // listener churn that trips Firestore's internal watch-stream assertion.
        const unsubscribeExpert = subscribeToFieldExpert(
            providerId,
            (data) => {
                setFieldExpert(data ?? null);
                setLoading(false);
            },
            (err) => {
                setError(err.message);
                setLoading(false);
            }
        );

        // Subscribe to incoming consultation requests (pending)
        const unsubscribeIncoming = subscribeToIncomingConsultations(
            providerId,
            (bookings) => {
                setIncomingConsultations(bookings);
            },
            (err) => {
                console.error('❌ Error fetching incoming consultations:', err);
                setError(err.message);
            }
        );

        // Subscribe to upcoming consultations (accepted)
        const unsubscribeUpcoming = subscribeToUpcomingConsultations(
            providerId,
            (bookings) => {
                setUpcomingConsultations(bookings);
            },
            (err) => {
                console.error('❌ Error fetching upcoming consultations:', err);
            }
        );

        return () => {
            unsubscribeExpert();
            unsubscribeIncoming();
            unsubscribeUpcoming();
        };
    }, [providerId]);

    return {
     fieldExpert,
        loading,
        error,
        incomingConsultations,
        upcomingConsultations,
    };
};

export { updateConsultationStatusService as updateConsultationStatus };
export { acceptConsultationAndConfirmService as acceptConsultationAndConfirm };
export { setConsultationAvailabilityService as setConsultationAvailability };

