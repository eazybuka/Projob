export interface UserProps {
    user: object;
}



export interface User {
    uid?:string
    role?:string
}




export interface ServiceRequestItem {
    serviceName: string;
    subcategoryName: string;
    subServiceName: string;
    price: number;
    duration: string;
    description?: string;
}

export interface ServiceRequest {
    id?: string;
    userId: string;
    userName: string;
    userPhone: string;
    userLocation: {
        address: string;
        latitude: number;
        longitude: number;
    };
    services: ServiceRequestItem[];
    totalAmount: number;
    preferredDate: string;
    preferredTime: string;
    // Set by the createServiceRequest function from the curfew computation.
    scheduledDurationMinutes?: number;
    scheduledEndTime?: string;
    additionalNotes?: string;
    status: 'pending' | 'accepted' | 'rejected' | 'completed' | 'cancelled';
    acceptedBy?: string;
    acceptedByName?: string;
    createdAt: any;
    updatedAt: any;
}

export interface Provider {
    id: string;
    name: string;
    email: string;
    phone: string;
    profileImage?: string;
    rating: number;
    servicesOffered: string[];
    location: {
        latitude: number;
        longitude: number;
    };
    fcmToken?: string;
}