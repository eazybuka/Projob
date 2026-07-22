// // src/hooks/use-field-expert.tsx
//
// import { useState, useEffect } from 'react';
// import { subscribeToFieldExpert } from '@/services/services.tsx';
// import {
//     subscribeToIncomingConsultations,
//     subscribeToUpcomingConsultations,
//     updateConsultationStatus as updateConsultationStatusService,
// } from '@/services/services.tsx';
// import type { FieldExpert} from '../../interfaces/interfaces.ts';
//
// export const useFieldExperts = (expertId: string) => {
//     const [fieldExpert, setFieldExpert] = useState<FieldExpert | null>(null);
//     const [incomingConsultations, setIncomingConsultations] = useState([]);
//     const [upcomingConsultations, setUpcomingConsultations] = useState([]);
//     const [loading, setLoading] = useState(true);
//     const [error, setError] = useState<string | null>(null);
//
//     useEffect(() => {
//         if (!expertId) {
//             setLoading(false);
//             return;
//         }
//
//         let unsubscribeExpert: (() => void) | undefined;
//         let unsubscribeIncoming: (() => void) | undefined;
//         let unsubscribeUpcoming: (() => void) | undefined;
//
//         // Subscribe to field-experts/{expertId} document
//         unsubscribeExpert = subscribeToFieldExpert(
//             expertId,
//             (data) => {
//                 if (data) {
//                     setFieldExpert(data);
//                 } else {
//                     setFieldExpert(null);
//                 }
//                 setLoading(false);
//             },
//             (err) => {
//                 setError(err.message);
//                 setLoading(false);
//             }
//         );
//
//         // Subscribe to incoming consultation requests (pending)
//         unsubscribeIncoming = subscribeToIncomingConsultations(
//             expertId,
//             (bookings) => {
//                 console.log('✅ Incoming consultations updated:', bookings);
//                 setIncomingConsultations(bookings);
//             },
//             (err) => {
//                 console.error('❌ Error fetching incoming consultations:', err);
//                 setError(err.message);
//             }
//         );
//
//         // Subscribe to upcoming consultations (accepted)
//         unsubscribeUpcoming = subscribeToUpcomingConsultations(
//             expertId,
//             (bookings) => {
//                 console.log('✅ Upcoming consultations updated:', bookings);
//                 setUpcomingConsultations(bookings);
//             },
//             (err) => {
//                 console.error('❌ Error fetching upcoming consultations:', err);
//             }
//         );
//
//         // Cleanup all subscriptions on unmount
//         return () => {
//             if (unsubscribeExpert) unsubscribeExpert();
//             if (unsubscribeIncoming) unsubscribeIncoming();
//             if (unsubscribeUpcoming) unsubscribeUpcoming();
//         };
//     }, [expertId]);
//
//     return {
//         fieldExpert,
//         incomingConsultations,
//         upcomingConsultations,
//         loading,
//         error,
//     };
// };
//
// export { updateConsultationStatusService as updateConsultationStatus };