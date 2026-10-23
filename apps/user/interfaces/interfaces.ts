import  {type ReactNode} from "react";
import * as React from "react";
import {

    Timestamp
} from 'firebase/firestore';
export interface HeaderProps {
    leftSide ?: ReactNode | ReactNode[] |string | null;
    rightSide?: ReactNode | ReactNode[] |string | null;
    leftStyle ?: string ;
    rightStyle  ?: string ;
    EnableProfile ?: boolean;
}

export interface InputProps extends React.ComponentProps<"input"> {
    leftIcon?: React.ReactNode;
    rightIcon?: React.ReactNode;
    icon?: React.ReactNode;
}


export interface ServicesProps {
    id?: number,
    image?: string;
    bookingId: string;
    trackOrderId: string;
    orderType: "service" | "consultation" | "course";
    orderStatus: "upcoming" | "confirmed" | "provider_en_route" | "provider_arrived" | "service_started" | "completed" | "approved" | "disputed" | "refunded" | "cancelled_client_no_show" | "cancelled_provider_no_show" | "cancelled_by_client" | "cancelled";
    paymentStatus: "paid" | "unpaid";
    service: {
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


export interface EventProps {
    id: string | number;
    image: string;
    eventName: string;
    ticketId: string;
    Address: string;
    NumberOfTicket: string | number;
    date: string;
    time: string;
    duration: string;
    /** Set when the event was cancelled: queued | processing | refunded | refund_error. */
    refundStatus?: string;
}



export interface LocationData {
    latitude: number;
    longitude: number;
    accuracy: number;
}


export interface UserProps {
    user: object;
}



export interface User {
    uid?:string
    role?:string
}


export interface ConsultationProps {
    id: number,
    consultationName: string;
    mode: string;
    duration: string;
    date: string;
    time: string;
    orderStatus?: any;
}

export interface Booking {
    id: string;
    requestId: string;
    clientName: string;
    clientImage: string;
    serviceRequired: string;
    date: string;
    time: string;
    duration: string;
    userId: string;
    userPhone: string;
    userEmail: string;
    services: [];
    totalAmount: string;
    distance: number;
    userLocation: object;
    userAddress: string;
    additionalNotes: string;
    expiresAt: Timestamp;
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

export interface ConversationDoc {
    requestId: string;
    orderId: string | null;
    participants: string[];
    userId: string;
    userName: string;
    userProfileImage?: string;
    expertId: string;
    expertName: string;
    expertProfileImage?: string;
    title: string;
    lastMessage?: string;
    lastMessageAt?: Timestamp | null;
    lastSenderId?: string;
    isResolved?: boolean;
    resolvedAt?: Timestamp;
}