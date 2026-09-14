// hooks/useNearbyServices.ts
import { useState, useEffect } from 'react';
import { getNearbyServices, filterServicesByName, searchServices } from '@/services/services.ts';
import type { GeoPoint } from 'firebase/firestore';

interface Service {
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
    providerLocation?: string | GeoPoint;
}

interface UseNearbyServicesReturn {
    services: Service[];
    filteredServices: Service[];
    loading: boolean;
    error: string | null;
    refetch: (radius?: number) => Promise<void>;
    filterByServiceName: (serviceName: string) => void;
    searchByTerm: (term: string) => void;
    currentRadius: number;
}

export const useNearbyServices = (
    userId: string,
    initialRadiusInKm: number = 50
): UseNearbyServicesReturn => {
    const [services, setServices] = useState<Service[]>([]);
    const [filteredServices, setFilteredServices] = useState<Service[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [currentRadius, setCurrentRadius] = useState(initialRadiusInKm);
    const [currentServiceName, setCurrentServiceName] = useState<string>('all');
    const [currentSearchTerm, setCurrentSearchTerm] = useState<string>('');

    const fetchNearbyServices = async (radius: number = currentRadius) => {
        if (!userId) {
            setLoading(false);
            setError('User ID is required');
            return;
        }

        try {
            setLoading(true);
            setError(null);
            const nearbyServices = await getNearbyServices(userId, radius);
            setServices(nearbyServices);
            setFilteredServices(nearbyServices);
            setCurrentRadius(radius);
        } catch (err) {
            const errorMessage =
                err instanceof Error ? err.message : 'Failed to fetch nearby services';
            setError(errorMessage);
            setServices([]);
            setFilteredServices([]);
        } finally {
            setLoading(false);
        }
    };

    const filterByServiceName = (serviceName: string) => {
        setCurrentServiceName(serviceName);
        let filtered = filterServicesByName(services, serviceName);
        if (currentSearchTerm) {
            filtered = searchServices(filtered, currentSearchTerm);
        }
        setFilteredServices(filtered);
    };

    const searchByTerm = (term: string) => {
        setCurrentSearchTerm(term);
        let filtered = searchServices(services, term);
        if (currentServiceName && currentServiceName !== 'all') {
            filtered = filterServicesByName(filtered, currentServiceName);
        }
        setFilteredServices(filtered);
    };

    useEffect(() => {
        fetchNearbyServices();
    }, [userId]);

    return {
        services,
        filteredServices,
        loading,
        error,
        refetch: fetchNearbyServices,
        filterByServiceName,
        searchByTerm,
        currentRadius,
    };
};