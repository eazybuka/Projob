// services/locationServices.ts
import { db } from '@/config/firebase';
import { GeoPoint, doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';

/**
 * Calculate distance between two coordinates in kilometers
 */
export const calculateDistance = (
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
): number => {
    const R = 6371; // Earth's radius in kilometers
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
};

/**
 * Get current user's location from their profile
 */
export const getUserLocation = async (userId: string): Promise<GeoPoint | null> => {
    try {
        const userDocRef = doc(db, 'users', userId);
        const userDoc = await getDoc(userDocRef);

        if (userDoc.exists()) {
            const userData = userDoc.data();
            console.log('location data in services', userData);
            return userData.location || null;
        }
        return null;
    } catch (error) {
        console.error('Error getting user location:', error);
        throw new Error('Failed to get user location');
    }
};

/**
 * Get nearby service providers within a radius (WITHOUT GeoFirestore - manual implementation)
 */
export const getNearbyProviders = async (
    userLocation: GeoPoint,
    radiusInKm: number = 50
): Promise<any[]> => {
    try {
        console.log('Searching for providers near:', userLocation.latitude, userLocation.longitude, 'within', radiusInKm, 'km');

        // Get all providers manually (we'll filter by distance)
        const usersRef = collection(db, 'users');
        const providersQuery = query(
            usersRef,
            where('role', '==', 'provider'),
            where('isActive', '==', true)
        );

        const snapshot = await getDocs(providersQuery);

        console.log('Found', snapshot.size, 'total providers');

        const providers: any[] = [];

        snapshot.forEach((doc) => {
            const data = doc.data();

            // Check if provider has location
            if (data.location && data.location.latitude && data.location.longitude) {
                // Calculate distance
                const distance = calculateDistance(
                    userLocation.latitude,
                    userLocation.longitude,
                    data.location.latitude,
                    data.location.longitude
                );

                // Only include if within radius
                if (distance <= radiusInKm) {
                    providers.push({
                        id: doc.id,
                        userId: doc.id,
                        ...data,
                        distance: distance,
                    });
                }
            }
        });

        console.log('Found', providers.length, 'providers within', radiusInKm, 'km');

        // Sort by distance (closest first)
        return providers.sort((a, b) => a.distance - b.distance);
    } catch (error) {
        console.error('Error getting nearby providers:', error);
        throw new Error('Failed to get nearby providers');
    }
};

export interface Service {
    id: string;
    userId: string;
    name: string;
    description?: string;
    price: number;
    duration?: string;
    category?: string;
    image?: string;
    verified: boolean;
    distance?: number;
    providerName?: string;
    providerLocation?: GeoPoint | string;
}

/**
 * Get services from nearby providers
 */
export const getNearbyServices = async (
    userId: string,
    radiusInKm: number = 50
): Promise<Service[]> => {
    try {
        console.log('Getting nearby services for user:', userId);

        // Get user's location
        const userLocation = await getUserLocation(userId);
        if (!userLocation) {
            console.error('User location not found for user:', userId);
            throw new Error('User location not found. Please enable location services.');
        }

        console.log('User location:', userLocation.latitude, userLocation.longitude);

        // Get nearby providers
        const nearbyProviders = await getNearbyProviders(userLocation, radiusInKm);

        console.log('Found nearby providers:', nearbyProviders.length);

        if (nearbyProviders.length === 0) {
            console.log('No providers found within', radiusInKm, 'km');
            return [];
        }

        // Get provider IDs
        const providerIds = nearbyProviders.map((p) => p.id || p.userId);

        console.log('Fetching services for', providerIds.length, 'providers');

        // Fetch services from these providers
        const allServices: Service[] = [];

        for (const providerId of providerIds) {
            try {
                const servicesDocRef = doc(db, 'services', providerId);
                const servicesDoc = await getDoc(servicesDocRef);

                if (servicesDoc.exists()) {
                    const serviceData = servicesDoc.data();
                    const provider = nearbyProviders.find((p) => (p.id || p.userId) === providerId);

                    // Get provider details
                    const userDocRef = doc(db, 'users', providerId);
                    const userDoc = await getDoc(userDocRef);
                    const userData = userDoc.exists() ? userDoc.data() : null;

                    // If services have verified services array, map them
                    if (serviceData.verifiedServices && Array.isArray(serviceData.verifiedServices)) {
                        console.log(`Provider ${providerId} has ${serviceData.verifiedServices.length} verified services`);

                        serviceData.verifiedServices.forEach((service: any) => {
                            allServices.push({
                                id: service.id || `${providerId}-${service.name}`,
                                userId: providerId,
                                name: service.name || service.serviceName || 'Unnamed Service',
                                description: service.description || '',
                                price: service.price || 0,
                                duration: service.duration || service.estimatedDuration || 'N/A',
                                category: service.category || 'General',
                                image: service.image || service.imageUrl || '',
                                verified: serviceData.verified || false,
                                distance: provider?.distance || 0,
                                providerName: userData ? `${userData.firstName} ${userData.lastName}` : 'Unknown Provider',
                                providerLocation: provider?.location,
                            });
                        });
                    } else {
                        console.log(`Provider ${providerId} has no verified services`);
                    }
                } else {
                    console.log(`No services document found for provider ${providerId}`);
                }
            } catch (providerError) {
                console.error(`Error fetching services for provider ${providerId}:`, providerError);
                // Continue with other providers
            }
        }

        console.log('Total services found:', allServices.length);

        // Sort by distance (closest first)
        return allServices.sort((a, b) => (a.distance || 0) - (b.distance || 0));
    } catch (error) {
        console.error('Error getting nearby services:', error);
        throw error; // Re-throw the original error with its message
    }
};

/**
 * Filter services by service name
 */
export const filterServicesByName = (
    services: Service[],
    serviceName: string
): Service[] => {
    if (serviceName === 'all' || !serviceName) {
        return services;
    }
    return services.filter(
        (service) => service.name.toLowerCase() === serviceName.toLowerCase()
    );
};

/**
 * Search services by name or description
 */
export const searchServices = (services: Service[], searchTerm: string): Service[] => {
    if (!searchTerm || searchTerm.trim() === '') {
        return services;
    }

    const term = searchTerm.toLowerCase();
    return services.filter(
        (service) =>
            service.name.toLowerCase().includes(term) ||
            service.description?.toLowerCase().includes(term) ||
            service.providerName?.toLowerCase().includes(term)
    );
};