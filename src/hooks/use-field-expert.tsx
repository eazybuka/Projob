import { useState, useEffect } from 'react';
import {
  subscribeToFieldExpert

} from '@/services/services.tsx';
import type {FieldExpert, ConsultationBooking} from "../../interfaces/interfaces.ts";

import {
    subscribeToIncomingConsultations,
    subscribeToUpcomingConsultations,
    updateConsultationStatus as updateConsultationStatusService,
} from '@/services/services.tsx';
export const useFieldExpert = (providerId: string) => {
    const [fieldExpert, setFieldExpert] = useState<FieldExpert | null>(null);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [incomingConsultations, setIncomingConsultations] = useState<ConsultationBooking[]>([]);
    const [upcomingConsultations, setUpcomingConsultations] = useState<ConsultationBooking[]>([]);




        let unsubscribeExpert: (() => void) | undefined;
        let unsubscribeIncoming: (() => void) | undefined;
        let unsubscribeUpcoming: (() => void) | undefined;

    useEffect(() => {
        if (!providerId) {
            setLoading(false);
            return;
        }

        const unsubscribe = subscribeToFieldExpert(
            providerId,
            (data) => {
                if (data) {
                    console.log('field expert' , data)
                    setFieldExpert(data);

                } else {
                    setFieldExpert(null);
                }
                setLoading(false);
            },
            (err) => {
                setError(err.message);
                setLoading(false);
            }
        );


        //yio
        unsubscribeExpert = subscribeToFieldExpert(
            providerId,
            (data) => {
                if (data) {
                    setFieldExpert(data);
                } else {
                    setFieldExpert(null);
                }
                setLoading(false);
            },
            (err) => {
                setError(err.message);
                setLoading(false);
            }
        );

        // Subscribe to incoming consultation requests (pending)
        unsubscribeIncoming = subscribeToIncomingConsultations(
            providerId,
            (bookings) => {
                console.log('✅ Incoming consultations updated:', bookings);
                setIncomingConsultations(bookings);
            },
            (err) => {
                console.error('❌ Error fetching incoming consultations:', err);
                setError(err.message);
            }
        );

        // Subscribe to upcoming consultations (accepted)
        unsubscribeUpcoming = subscribeToUpcomingConsultations(
            providerId,
            (bookings) => {
                console.log('✅ Upcoming consultations updated:', bookings);
                setUpcomingConsultations(bookings);
            },
            (err) => {
                console.error('❌ Error fetching upcoming consultations:', err);
            }
        );
        return () =>{
            if (unsubscribeExpert) unsubscribeExpert();
            if (unsubscribeIncoming) unsubscribeIncoming();
            if (unsubscribeUpcoming) unsubscribeUpcoming();
            unsubscribe();
        }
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

