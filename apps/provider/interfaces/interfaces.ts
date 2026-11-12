import  {type ReactNode} from "react";
import * as React from "react";
import {

    Timestamp
} from 'firebase/firestore';
export interface HeaderProps {
    Title: string;
    Buttons?: ReactNode | ReactNode[];
}

export interface InputProps extends React.ComponentProps<"input"> {
    leftIcon?: React.ReactNode;
    rightIcon?: React.ReactNode;
    icon?: React.ReactNode;
}


export interface dataProps {
    id: number,
    buyerName: string,
    amount: number,
    quantity: number,
    dateTime: string,
    status: string
}


export interface ServicesProps {
    id?: string,
    image?: string;
    bookingId: string;
    trackOrderId: string;
    orderType: "service" | "consultation" | "course";
    orderStatus: "upcoming" | "confirmed" | "provider_en_route" | "provider_arrived" | "service_started" | "completed" | "approved" | "disputed" | "refunded" | "cancelled_client_no_show" | "cancelled_provider_no_show" | "cancelled_by_client" | "cancelled";
    paymentStatus: "paid" | "unpaid";
    service?: {
        serviceName: string;
        subcategoryName: string;
        subServiceName: string;
        price: number;
        duration: string;
    };
    totalAmount: number;
    dueDate: Timestamp | null;
    preferredDate: string;
    preferredTime: string;
    userName: string;
    userPhone: string;
    providerName: string;
    location: string;
    rating: number | null;
    createdAt: Timestamp;
}


export interface ConsultationProps {
    id: number,
    image: string;
    clientName: string;
    consultationName: string;
    mode:string;
    date: string;
    time: string;
    status: string
}


export interface CourseProps {
    id: number,
    image: string;
    clientName: string;
    courseName: string;
    status:string;
    date: string;
    time: string;
}


export interface WalletProps {
    id: number | string;
    description: string;
    price: string;
    date: string;
}


 export interface UserProps {
   user: object;
}



export interface User {
    uid?:string
    role?:string
}


export interface SubService {
    id: string;
    name: string;
    description?: string;
    price: number | null;
    currency: string;
    duration: string | null;
    addOn?: boolean;
}

 export interface Subcategory {
    id: string;
    name: string;
    description: string;
    subServices: SubService[];
}

export interface Booking {
    id: string;
    requestId: string ;
    clientName: string;
    clientImage: string;
    serviceRequired: string;
    date: string;
    time: string;
    duration: string;
    userId: string,
    userPhone: string,
    userEmail: string,
    services:  [],
    totalAmount: string,
    distance: number,
    userLocation: object,
userAddress: string,
    additionalNotes: string,
    expiresAt: Timestamp,
    status: 'pending' | 'accepted' | 'declined' | 'completed';
    createdAt: Timestamp;
    resolvedAt?: Timestamp;
    resolutionStatus?: string;
}

export interface ConsultationBooking {
    id: string;
    requestId?: string;
    userId: string;
    userName: string;
    userEmail: string;
    userProfileImage?: string;
    expertiseType: string;
    category: string;
    preferences?: {
        reason?: string;
        experience?: string;
        hours?: number;
        sessionType?: "online" | "physical";
    };
    additionalNotes?: string;
    status: string;
    paymentStatus: string;
    createdAt: Timestamp;
    expiresAt: Timestamp;
    resolvedAt?: Timestamp;
    resolutionStatus?: string;
}

export interface VerifiedService {
    id: string;
    name: string;
    subcategories: Subcategory[];
}

export interface Service {
    id: string;
    verified: boolean;
    verifiedServices: VerifiedService[];
    amountEarned: number;
    upcomingBookingsCount: number;
    completedBookingsCount: number;
    incomingBookings: Booking[];
    upcomingBookings: Booking[];
    createdAt: Timestamp;
    updatedAt: Timestamp;
}


export interface Consultation {
    id: string;
    name: string;
    url: string;
    price: number;
    mode: string;
    duration: string;
}






export interface Course {
    id: string;
    title: string;
    category: string;
    price: number;
    videoUrl: string;
    bio: string;
    createdAt: Timestamp | Date;
    updatedAt: Timestamp | Date;
}
export interface FieldExpert {
    userId: string;
    /** Live fields of expertise (server-written on approval; what matching reads). */
    expertise: Array<{ id: string; name: string }>;
    /** Fields applied for and awaiting admin review. */
    pendingExpertise?: Array<{ id: string; name: string }>;
    /** Approved by an admin but waiting on the person's KYC approval. */
    awaitingKyc?: boolean;
    verifying?: boolean;
    rating: number;
    ratingCount: number;
    verified: boolean;
    // Missing/undefined means available — see notifyNearbyFieldExperts matching.
    isAvailableForConsultations?: boolean;
    amountEarned: number;
    courses: Course[];
    upcomingConsultations: Consultation[];
    incomingConsultations: Consultation[],
    upcomingExams:[];
    completedExams: [];
    consultations: Consultation[];
    bookings: Booking[];
    completedConsultations : [];
    createdAt: Timestamp;
    updatedAt: Timestamp;
}

export interface UploadCourseData {
    title: string;
    category: string;
    price: number;
    videoFile: File;
    bio: string;
}


export interface Exam {
    id: string;
    studentName: string;
    studentAvatar?: string;
    courseId: string;
    courseName: string;
    scheduledDate: Date | Timestamp;
    scheduledTime: string;
    status: 'upcoming' | 'completed' | 'cancelled';
    score?: number;
}

export interface CourseDetailsData {
    course: Course | null;
    upcomingExams: Exam[];
    completedExams: Exam[];
    copiesSold: number;
    rating: number;
}


export interface ConsultationOffering {
    id: string;
    title: string;
    category: string;
    price: number;
    imageUrl: string;
    bio: string;
    rating: number;
    createdAt: Date | Timestamp;
    updatedAt: Date | Timestamp;
}

export interface UploadConsultationData {
    title: string;
    category: string;
    price: number;
    imageFile: File;
    bio: string;
    rating: number;
}