// src/services/services.tsx
import {

    onSnapshot,

    Timestamp
} from 'firebase/firestore';
import { db , storage, functions } from '../config/firebase';
import { httpsCallable } from 'firebase/functions';
import type {Service , Booking , FieldExpert} from "../../interfaces/interfaces.ts";
import { doc, getDoc, getDocs, updateDoc, serverTimestamp , collection , query , where} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import type { UploadCourseData, Course, CourseDetailsData, Exam , UploadConsultationData, ConsultationOffering, ConsultationBooking} from '../../interfaces/interfaces.ts';
import type { Order } from '@/pages/bookings/bookings.tsx';
import { compressImage } from "@/lib/compress-image";

// Millis of a Firestore Timestamp, tolerant of the plain { seconds } shape.
const timestampToMillis = (
    ts: { toMillis?: () => number; seconds?: number } | null | undefined
): number | null => {
    if (!ts) return null;
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts.seconds === 'number') return ts.seconds * 1000;
    return null;
};




const SERVICE_PROVIDERS_COLLECTION = 'services';
const FIELD_EXPERT_COLLECTION = 'field-experts';

// Subscribe to service provider with all data (real-time)
export const subscribeToServiceProvider = (
    providerId: string,
    callback: (provider: Service | null) => void,
    onError?: (error: Error) => void
) => {
    const docRef = doc(db, SERVICE_PROVIDERS_COLLECTION, providerId);

    const unsubscribe = onSnapshot(
        docRef,
        (docSnap) => {
            if (docSnap.exists()) {
                const data = docSnap.data();

                const providerData = {
                    id: docSnap.id,
                    ...data,
                    // Don't use arrays from the service document anymore
                    // They will be fetched from subcollections instead
                } as Service;

                callback(providerData);
            } else {
                callback(null);
            }
        },
        (error) => {
            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};

// Subscribe to incoming bookings from users/{providerId}/incomingBookings subcollection
export const subscribeToIncomingBookings = (
    providerId: string,
    callback: (bookings: Booking[]) => void,
    onError?: (error: Error) => void
) => {
    const incomingBookingsRef = collection(db, 'users', providerId, 'incomingBookings');
    const q = query(incomingBookingsRef, where('status', '==', 'pending'));

    const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
            const bookings: Booking[] = [];

            snapshot.forEach((doc) => {
                const data = doc.data();

                const booking: Booking = {
                    id: doc.id,
                    requestId: data.requestId || doc.id,
                    clientName: data.userName || 'Unknown User',
                    clientImage: data.userProfileImage || '',
                    serviceRequired: data.services?.[0]?.subServiceName || 'Service',
                    date: data.preferredDate || '',
                    time: data.preferredTime || '',
                    duration: data.services?.[0]?.duration || 'N/A',
                    status: data.status || 'pending',
                    userId: data.userId || '',
                    userPhone: data.userPhone || '',
                    userEmail: data.userEmail || '',
                    services: data.services || [],
                    totalAmount: data.totalAmount || 0,
                    distance: data.distance || 0,
                    userLocation: data.userLocation || {},
                    userAddress: data.userAddress || '',
                    additionalNotes: data.additionalNotes || '',
                    createdAt: data.createdAt,
                    expiresAt: data.expiresAt,
                };

                bookings.push(booking);
            });

            // Drop any request whose 60s window has already passed, so a provider is
            // never offered a dead request even before the cron sweep flips its status.
            const nowMs = Date.now();
            const liveBookings = bookings.filter((b) => {
                const expMs = timestampToMillis(b.expiresAt);
                return expMs === null || expMs > nowMs;
            });

            // Sort by creation time (newest first)
            liveBookings.sort((a, b) => {
                const timeA = a.createdAt?.seconds || 0;
                const timeB = b.createdAt?.seconds || 0;
                return timeB - timeA;
            });

            callback(liveBookings);
        },
        (error) => {
            console.error('Error listening to incoming bookings:', error);
            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};

// Subscribe to "awaiting payment" bookings: this provider accepted, but the user
// has not paid yet (subdocument status is still 'accepted'; it becomes 'confirmed'
// once paid). Read only on the dashboard; the real paid jobs come from the orders
// collection via subscribeToProviderOrders below.
export const subscribeToAwaitingPaymentBookings = (
    providerId: string,
    callback: (bookings: Booking[]) => void,
    onError?: (error: Error) => void
) => {
    const incomingBookingsRef = collection(db, 'users', providerId, 'incomingBookings');
    const q = query(incomingBookingsRef, where('status', '==', 'accepted'));

    const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
            const bookings: Booking[] = [];

            snapshot.forEach((doc) => {
                const data = doc.data();

                const booking: Booking = {
                    id: doc.id,
                    requestId: data.requestId || doc.id,
                    clientName: data.userName || 'Unknown User',
                    clientImage: data.userProfileImage || '',
                    serviceRequired: data.services?.[0]?.subServiceName || 'Service',
                    date: data.preferredDate || '',
                    time: data.preferredTime || '',
                    duration: data.services?.[0]?.duration || 'N/A',
                    status: data.status || 'accepted',
                    // Additional fields
                    userId: data.userId || '',
                    userPhone: data.userPhone || '',
                    userEmail: data.userEmail || '',
                    services: data.services || [],
                    totalAmount: data.totalAmount || 0,
                    distance: data.distance || 0,
                    userLocation: data.userLocation || {},
                    userAddress: data.userAddress || '',
                    additionalNotes: data.additionalNotes || '',
                    createdAt: data.createdAt,
                    expiresAt: data.expiresAt,
                };

                bookings.push(booking);
            });

            // Sort by date/time
            bookings.sort((a, b) => {
                const dateA = new Date(`${a.date} ${a.time}`).getTime();
                const dateB = new Date(`${b.date} ${b.time}`).getTime();
                return dateA - dateB;
            });

            callback(bookings);
        },
        (error) => {
            console.error('Error listening to upcoming bookings:', error);
            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};

// Subscribe to the provider's paid, upcoming jobs from the orders collection.
// Same source and bucket the Bookings page calls "upcoming": query by providerId
// (single equality, no composite index) then filter the active order statuses in
// JS. Each order is returned with its own doc id, which the details route needs.
export const subscribeToProviderOrders = (
    providerId: string,
    callback: (orders: Order[]) => void,
    onError?: (error: Error) => void
) => {
    const q = query(collection(db, 'orders'), where('providerId', '==', providerId));

    const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
            const orders = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Order));
            const upcoming = orders.filter((o) =>
                ['confirmed', 'provider_en_route', 'service_started'].includes(o.orderStatus)
            );
            callback(upcoming);
        },
        (error) => {
            console.error('Error listening to provider orders:', error);
            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};

// Subscribe to a single order by its doc id (realtime). The booking-detail routes
// pass the order id in the URL; the details page needs the live doc to show status
// and to resolve the chat thread (requestId) + the client's phone for calling.
export const subscribeToOrder = (
    orderId: string,
    callback: (order: Order | null) => void,
    onError?: (error: Error) => void
) => {
    const ref = doc(db, 'orders', orderId);

    const unsubscribe = onSnapshot(
        ref,
        (snap) => {
            if (!snap.exists()) {
                callback(null);
                return;
            }
            callback({ id: snap.id, ...snap.data() } as Order);
        },
        (error) => {
            console.error('Error listening to order:', error);
            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};

// Subscribe to all of the provider's consultation orders (any status) for the
// field-expert calendar. Single equality on providerId (no composite index); the
// consultation orderType is filtered in JS.
export const subscribeToProviderConsultationOrders = (
    providerId: string,
    callback: (orders: Order[]) => void,
    onError?: (error: Error) => void
) => {
    const q = query(collection(db, 'orders'), where('providerId', '==', providerId));

    const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
            const orders = snapshot.docs
                .map((d) => ({ id: d.id, ...d.data() } as Order))
                .filter((o) => o.orderType === 'consultation');
            callback(orders);
        },
        (error) => {
            console.error('Error listening to provider consultation orders:', error);
            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};

// One-shot: resolve a consultation requestId to its order doc id for a given provider.
// Field-expert dashboard cards live under users/{expertId}/incomingConsultations and are
// keyed by requestId, but the paid order lives in `orders` under its own doc id — which
// the details/call flow needs. Queries by providerId (single equality: rules-safe and no
// composite index) and matches the requestId in JS. Returns null when there's no order
// yet (e.g. an accepted request the client hasn't paid for).
export const resolveConsultationOrderId = async (
    providerId: string,
    requestId: string
): Promise<string | null> => {
    if (!providerId || !requestId) return null;
    const q = query(collection(db, 'orders'), where('providerId', '==', providerId));
    const snapshot = await getDocs(q);
    const match = snapshot.docs.find((d) => (d.data() as Order).requestId === requestId);
    return match ? match.id : null;
};

// A conversation summary row for the provider's messages inbox.
export interface ProviderConversation {
    id: string;
    requestId: string;
    orderId: string | null;
    userId: string;
    userName: string;
    userProfileImage?: string;
    title: string;
    lastMessage?: string;
    lastMessageAt?: Timestamp | null;
    lastSenderId?: string;
}

// Subscribe to every consultation thread this expert is a participant in, newest
// activity first. array-contains is a single-field condition (no composite index);
// ordering by lastMessageAt is done in JS so no index is required.
export const subscribeToProviderConversations = (
    expertId: string,
    callback: (conversations: ProviderConversation[]) => void,
    onError?: (error: Error) => void
) => {
    const q = query(
        collection(db, 'conversations'),
        where('participants', 'array-contains', expertId)
    );

    const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
            const rows = snapshot.docs.map(
                (d) => ({ id: d.id, ...d.data() } as ProviderConversation)
            );
            rows.sort((a, b) => {
                const ta = timestampToMillis(a.lastMessageAt) ?? 0;
                const tb = timestampToMillis(b.lastMessageAt) ?? 0;
                return tb - ta;
            });
            callback(rows);
        },
        (error) => {
            console.error('Error listening to provider conversations:', error);
            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};

// Update booking status in the subcollection
export const updateBookingStatus = async (
    providerId: string,
    bookingId: string,
    newStatus: 'accepted' | 'declined'
): Promise<void> => {
    try {
        if (newStatus === 'accepted') {
            // Atomic transaction in backend to prevent race condition
            const acceptCallable = httpsCallable<{ requestId: string }, { success: boolean }>(
                functions,
                'acceptServiceBooking'
            );
            await acceptCallable({ requestId: bookingId });
            console.log(`✅ Booking ${bookingId} atomically accepted via acceptServiceBooking`);
        } else {
            // Update the booking in users/{providerId}/incomingBookings/{bookingId}
            const bookingRef = doc(db, 'users', providerId, 'incomingBookings', bookingId);
            await updateDoc(bookingRef, {
                status: newStatus,
                updatedAt: Timestamp.now()
            });
            console.log(`✅ Booking ${bookingId} updated to ${newStatus}`);
        }
    } catch (error) {
        console.error('❌ Error updating booking status:', error);
        throw error;
    }
};


// Subscribe to field expert
export const subscribeToFieldExpert = (
    providerId: string,
    callback: (provider: FieldExpert | null) => void,
    onError?: (error: Error) => void
) => {

    const docRef = doc(db, FIELD_EXPERT_COLLECTION, providerId);

    const unsubscribe = onSnapshot(
        docRef,
        (docSnap) => {


            if (docSnap.exists()) {
                const data = docSnap.data();

                const providerData = {
                    id: docSnap.id,
                    ...data,
                } as unknown as FieldExpert;

                callback(providerData);
            } else {
                callback(null);
            }
        },
        (error) => {

            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};





/**
 * Uploads a video file to Firebase Storage
 */
const uploadVideoToStorage = async (
    userId: string,
    videoFile: File,
    courseId: string
): Promise<string> => {
    try {
        // Create a unique path for the video
        const videoPath = `courses/${userId}/${courseId}/${videoFile.name}`;
        const videoRef = ref(storage, videoPath);

        // Upload the file
        const snapshot = await uploadBytes(videoRef, videoFile);

        // Get the download URL
        const downloadURL = await getDownloadURL(snapshot.ref);

        return downloadURL;
    } catch (error) {
        console.error('Error uploading video:', error);
        throw new Error('Failed to upload video. Please try again.');
    }
};

/**
 * Adds a course to the field expert's courses array
 */
export const uploadCourse = async (
    userId: string,
    courseData: UploadCourseData
): Promise<{ success: boolean; courseId: string }> => {


    try {
        // Validate inputs
        if (!userId) {
            throw new Error('User ID is required');
        }

        if (!courseData.title.trim()) {
            throw new Error('Course title is required');
        }

        if (!courseData.category) {
            throw new Error('Course category is required');
        }

        if (!courseData.price || courseData.price <= 0) {
            throw new Error('Valid course price is required');
        }

        if (!courseData.videoFile) {
            throw new Error('Video file is required');
        }

        if (!courseData.bio.trim()) {
            throw new Error('Course description is required');
        }

        // Validate video file size (10MB limit)
        const maxSize = 10 * 1024 * 1024; // 10MB in bytes
        if (courseData.videoFile.size > maxSize) {
            throw new Error('Video file size must be less than 10MB');
        }

        // Validate video file type
        if (!courseData.videoFile.type.startsWith('video/')) {
            throw new Error('Please upload a valid video file');
        }

        // Generate a unique course ID
        const courseId = `course_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        // Upload video to Firebase Storage
        const videoUrl = await uploadVideoToStorage(
            userId,
            courseData.videoFile,
            courseId
        );
        console.log('Video uploaded successfully:', videoUrl);

        // Reference to the field-expert document
        const fieldExpertRef = doc(db, 'field-experts', userId);

        // Check if the document exists
        const fieldExpertDoc = await getDoc(fieldExpertRef);
        if (!fieldExpertDoc.exists()) {
            throw new Error('Field expert profile not found');
        }

        console.log('Field expert document exists, updating...');

        // Get existing courses
        const existingData = fieldExpertDoc.data();
        const existingCourses = existingData.courses || [];

        // Create the course object with actual Date objects instead of serverTimestamp
        const now = new Date();
        const newCourse: Course = {
            id: courseId,
            title: courseData.title.trim(),
            category: courseData.category,
            price: Number(courseData.price),
            videoUrl: videoUrl,
            bio: courseData.bio.trim(),
            createdAt: now,
            updatedAt: now,
        };


        await updateDoc(fieldExpertRef, {
            courses: [...existingCourses, newCourse],
            updatedAt: serverTimestamp(),
        });


        return {
            success: true,
            courseId: courseId,
        };
    } catch (error: unknown) {
        console.error('Error uploading course:', error);
        if (error instanceof Error) {
            throw error;
        }
        throw new Error('Failed to upload course. Please try again.');
    }
};



// Subscribe to field expert
export const getFieldExpertCourses = (
    providerId: string,
    callback: (provider: Course | null) => void,
    onError?: (error: Error) => void
) => {

    const docRef = doc(db, FIELD_EXPERT_COLLECTION, providerId);
    const unsubscribe = onSnapshot(
        docRef,
        (docSnap) => {


            if (docSnap.exists()) {
                const data = docSnap.data();

                const providerData = {
                    id: docSnap.id,
                    ...data?.courses,
                } as unknown as Course;

                callback(providerData);
            } else {
                callback(null);
            }
        },
        (error) => {

            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};





/**
 * Get course details by course ID and user ID
 */
export const getCourseDetails = async (
    userId: string,
    courseId: string
): Promise<CourseDetailsData> => {
    try {
        if (!userId || !courseId) {
            throw new Error('User ID and Course ID are required');
        }

        // Get field expert document
        const fieldExpertRef = doc(db, 'field-experts', userId);
        const fieldExpertDoc = await getDoc(fieldExpertRef);

        if (!fieldExpertDoc.exists()) {
            throw new Error('Field expert profile not found');
        }

        const fieldExpertData = fieldExpertDoc.data();

        // Find the specific course
        const courses = fieldExpertData.courses || [];
        const course = courses.find((c: Course) => c.id === courseId);

        if (!course) {
            throw new Error('Course not found');
        }

        // Get upcoming exams for this course
        const allUpcomingExams = fieldExpertData.upcomingExams || [];
        const upcomingExams = allUpcomingExams.filter(
            (exam: Exam) => exam.courseId === courseId
        );

        // Get completed exams for this course
        const allCompletedExams = fieldExpertData.completedExams || [];
        const completedExams = allCompletedExams.filter(
            (exam: Exam) => exam.courseId === courseId
        );

        // Calculate copies sold (completed exams count)
        const copiesSold = completedExams.length;

        // Calculate average rating from completed exams
        const examsWithScores = completedExams.filter((exam: Exam) => exam.score);
        const averageRating = examsWithScores.length > 0
            ? examsWithScores.reduce((sum: number, exam: Exam) => sum + (exam.score || 0), 0) / examsWithScores.length
            : 0;

        return {
            course,
            upcomingExams,
            completedExams,
            copiesSold,
            rating: Number(averageRating.toFixed(1)),
        };
    } catch (error) {
        console.error('Error fetching course details:', error);
        if (error instanceof Error) {
            throw error;
        }
        throw new Error('Failed to fetch course details');
    }
};

/**
 * Delete a course
 */
export const deleteCourse = async (
    userId: string,
    courseId: string
): Promise<void> => {
    try {
        if (!userId || !courseId) {
            throw new Error('User ID and Course ID are required');
        }

        const fieldExpertRef = doc(db, 'field-experts', userId);
        const fieldExpertDoc = await getDoc(fieldExpertRef);

        if (!fieldExpertDoc.exists()) {
            throw new Error('Field expert profile not found');
        }

        const fieldExpertData = fieldExpertDoc.data();
        const courses = fieldExpertData.courses || [];

        // Filter out the course to delete
        const updatedCourses = courses.filter((c: Course) => c.id !== courseId);

        // Update the document
        await updateDoc(fieldExpertRef, {
            courses: updatedCourses,
            updatedAt: serverTimestamp(),
        });
    } catch (error) {
        console.error('Error deleting course:', error);
        if (error instanceof Error) {
            throw error;
        }
        throw new Error('Failed to delete course');
    }
};












/**
 * Uploads an image file to Firebase Storage
 */
const uploadImageToStorage = async (
    userId: string,
    imageFile: File,
    consultationId: string
): Promise<string> => {
    try {
        const imagePath = `consultations/${userId}/${consultationId}/${imageFile.name}`;
        const imageRef = ref(storage, imagePath);

        const snapshot = await uploadBytes(imageRef, await compressImage(imageFile));
        const downloadURL = await getDownloadURL(snapshot.ref);

        return downloadURL;
    } catch (error) {
        console.error('Error uploading image:', error);
        throw new Error('Failed to upload image. Please try again.');
    }
};

/**
 * Adds a consultation to the field expert's consultations array
 */
export  const uploadConsultation = async (
    userId: string,
    consultationData: UploadConsultationData
): Promise<{ success: boolean; consultationId: string }> => {
    try {
        if (!userId) {
            throw new Error('User ID is required');
        }

        if (!consultationData.title.trim()) {
            throw new Error('Consultation title is required');
        }

        if (!consultationData.category) {
            throw new Error('Consultation category is required');
        }

        if (!consultationData.price || consultationData.price <= 0) {
            throw new Error('Valid consultation price is required');
        }

        if (!consultationData.imageFile) {
            throw new Error('Image file is required');
        }

        if (!consultationData.bio.trim()) {
            throw new Error('Consultation description is required');
        }

        if (!consultationData.rating || consultationData.rating < 0 || consultationData.rating > 5) {
            throw new Error('Rating must be between 0 and 5');
        }

        // Validate image file size (5MB limit)
        const maxSize = 5 * 1024 * 1024;
        if (consultationData.imageFile.size > maxSize) {
            throw new Error('Image file size must be less than 5MB');
        }

        // Validate image file type
        if (!consultationData.imageFile.type.startsWith('image/')) {
            throw new Error('Please upload a valid image file');
        }

        // Generate a unique consultation ID
        const consultationId = `consultation_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        // Upload image to Firebase Storage
        const imageUrl = await uploadImageToStorage(
            userId,
            consultationData.imageFile,
            consultationId
        );

        console.log('Image uploaded successfully:', imageUrl);

        // Reference to the field-expert document
        const fieldExpertRef = doc(db, 'field-experts', userId);

        // Check if the document exists
        const fieldExpertDoc = await getDoc(fieldExpertRef);
        if (!fieldExpertDoc.exists()) {
            throw new Error('Field expert profile not found');
        }

        console.log('Field expert document exists, updating...');

        // Get existing consultations
        const existingData = fieldExpertDoc.data();
        const existingConsultations = existingData.consultations || [];

        // Create the consultation object
        const now = new Date();
        const newConsultation: ConsultationOffering = {
            id: consultationId,
            title: consultationData.title.trim(),
            category: consultationData.category,
            price: Number(consultationData.price),
            imageUrl: imageUrl,
            bio: consultationData.bio.trim(),
            rating: Number(consultationData.rating),
            createdAt: now,
            updatedAt: now,
        };

        console.log('New consultation object:', newConsultation);

        // Update the document with the new consultations array
        await updateDoc(fieldExpertRef, {
            consultations: [...existingConsultations, newConsultation],
            updatedAt: serverTimestamp(),
        });

        console.log('Consultation added to Firestore successfully');

        return {
            success: true,
            consultationId: consultationId,
        };
    } catch (error: unknown) {
        console.error('Error uploading consultation:', error);
        if (error instanceof Error) {
            throw error;
        }
        throw new Error('Failed to upload consultation. Please try again.');
    }
};

/**
 * Gets all consultations for a field expert
 */
export const getFieldExpertConsultations = async (userId: string): Promise<ConsultationOffering[]> => {
    try {
        const fieldExpertRef = doc(db, 'field-experts', userId);
        const fieldExpertDoc = await getDoc(fieldExpertRef);

        if (!fieldExpertDoc.exists()) {
            return [];
        }

        const data = fieldExpertDoc.data();
        return data.consultations || [];
    } catch (error) {
        console.error('Error fetching consultations:', error);
        throw new Error('Failed to fetch consultations');
    }
};







export const subscribeToIncomingConsultations = (
    expertId: string,
    callback: (bookings: ConsultationBooking[]) => void,
    onError?: (error: Error) => void
) => {
    // Listen on the whole subcollection and drop the "no experts available" sentinel
    // in JS. The equivalent Firestore `!=` filter builds an inequality target that,
    // when subscribed by several components at once (this hook + the nav badge hook)
    // and torn down on navigation, is a known trigger for Firestore's internal
    // watch-stream assertion. A plain collection listener avoids that code path.
    const ref = collection(db, 'users', expertId, 'incomingConsultations');

    const unsubscribe = onSnapshot(
        ref,
        (snapshot) => {
            const bookings: ConsultationBooking[] = [];

            snapshot.forEach((docSnap) => {
                const data = docSnap.data();
                if (data.status === 'no_experts_available') return;
                bookings.push({
                    id: docSnap.id,
                    requestId: data.requestId || docSnap.id,
                    userId: data.userId || '',
                    userName: data.userName || 'Unknown User',
                    userEmail: data.userEmail || '',
                    userProfileImage: data.userProfileImage || '',
                    expertiseType: data.expertiseType || '',
                    category: data.category || data.expertiseType || '',
                    preferences: data.preferences || {},
                    additionalNotes: data.additionalNotes || '',
                    status: data.status || 'pending',
                    paymentStatus: data.paymentStatus || 'unpaid',
                    createdAt: data.createdAt,
                    expiresAt: data.expiresAt,
                });
            });

            // Newest first
            bookings.sort((a, b) => {
                const timeA = a.createdAt?.seconds || 0;
                const timeB = b.createdAt?.seconds || 0;
                return timeB - timeA;
            });

            callback(bookings);
        },
        (error) => {
            console.error('Error listening to incoming consultations:', error);
            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};

// ---------------------------------------------------------------------------
// Subscribe to upcoming consultations (accepted, waiting for payment/confirm)
// Listens on users/{expertId}/incomingConsultations where status == "accepted"
// ---------------------------------------------------------------------------
export const subscribeToUpcomingConsultations = (
    expertId: string,
    callback: (bookings: ConsultationBooking[]) => void,
    onError?: (error: Error) => void
) => {
    const ref = collection(db, 'users', expertId, 'incomingConsultations');
    const q = query(ref, where('status', '==', 'accepted'));

    const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
            const bookings: ConsultationBooking[] = [];

            snapshot.forEach((docSnap) => {
                const data = docSnap.data();
                bookings.push({
                    id: docSnap.id,
                    requestId: data.requestId || docSnap.id,
                    userId: data.userId || '',
                    userName: data.userName || 'Unknown User',
                    userEmail: data.userEmail || '',
                    userProfileImage: data.userProfileImage || '',
                    expertiseType: data.expertiseType || '',
                    category: data.category || data.expertiseType || '',
                    preferences: data.preferences || {},
                    additionalNotes: data.additionalNotes || '',
                    status: data.status || 'accepted',
                    paymentStatus: data.paymentStatus || 'unpaid',
                    createdAt: data.createdAt,
                    expiresAt: data.expiresAt,
                });
            });

            // Sort by createdAt ascending (soonest first for upcoming)
            bookings.sort((a, b) => {
                const timeA = a.createdAt?.seconds || 0;
                const timeB = b.createdAt?.seconds || 0;
                return timeA - timeB;
            });

            callback(bookings);
        },
        (error) => {
            console.error('Error listening to upcoming consultations:', error);
            if (onError) onError(error as Error);
        }
    );

    return unsubscribe;
};


export const updateConsultationStatus = async (
    expertId: string,
    requestId: string,
    newStatus: 'accepted' | 'declined'
): Promise<void> => {
    try {
        const consultationRef = doc(
            db,
            'users',
            expertId,
            'incomingConsultations',
            requestId
        );

        await updateDoc(consultationRef, {
            status: newStatus,
            updatedAt: Timestamp.now(),
        });

        console.log(`✅ Consultation ${requestId} updated to ${newStatus}`);
    } catch (error) {
        console.error('❌ Error updating consultation status:', error);
        throw error;
    }
};

// Toggle whether an expert currently shows up in consultation matching.
// Missing/undefined on the doc means "available" (see notifyNearbyFieldExperts) —
// this only ever writes an explicit boolean.
export const setConsultationAvailability = async (
    expertId: string,
    isAvailable: boolean,
): Promise<void> => {
    await updateDoc(doc(db, 'field-experts', expertId), {
        isAvailableForConsultations: isAvailable,
    });
};

// Accept a consultation request, then wait briefly for the backend's claim
// transaction (notifyUserOnExpertAcceptance) to settle. Two experts can accept
// the same request within the match window — the loser's optimistic write above
// still "succeeds" locally, but the backend flips their doc to "expired" a
// moment later. Waiting here lets the caller show a correcting toast instead of
// a false "Request accepted!" success message.
export const acceptConsultationAndConfirm = (
    expertId: string,
    requestId: string,
): Promise<'accepted' | 'expired'> => {
    const consultationRef = doc(db, 'users', expertId, 'incomingConsultations', requestId);

    return updateDoc(consultationRef, {
        status: 'accepted',
        updatedAt: Timestamp.now(),
    }).then(
        () =>
            new Promise<'accepted' | 'expired'>((resolve) => {
                let settled = false;
                const timeout = setTimeout(() => {
                    if (!settled) {
                        settled = true;
                        unsubscribe();
                        resolve('accepted');
                    }
                }, 4000);
                const unsubscribe = onSnapshot(consultationRef, (snap) => {
                    if (!settled && snap.data()?.status === 'expired') {
                        settled = true;
                        clearTimeout(timeout);
                        unsubscribe();
                        resolve('expired');
                    }
                });
            }),
    );
};