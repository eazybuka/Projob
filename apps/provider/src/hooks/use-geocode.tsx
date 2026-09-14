// hooks/useGeocode.ts
import { useState, useEffect } from 'react';
import { GeoPoint } from 'firebase/firestore';
import { reverseGeocode, type LocationAddress } from '@/lib/utils.ts';

interface UseGeocodeReturn {
    address: LocationAddress | null;
    loading: boolean;
    error: string | null;
}

/**
 * Hook to convert coordinates to address using Nominatim
 */
export const useGeocode = (
    latitude: number | null,
    longitude: number | null
): UseGeocodeReturn => {
    const [address, setAddress] = useState<LocationAddress | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!latitude || !longitude) {
            return;
        }

        const fetchAddress = async () => {
            try {
                setLoading(true);
                setError(null);

                const result = await reverseGeocode(latitude, longitude);
                setAddress(result);
            } catch (err) {
                const errorMessage = err instanceof Error ? err.message : 'Failed to get address';
                setError(errorMessage);
                console.error('Geocoding error:', err);
            } finally {
                setLoading(false);
            }
        };

        fetchAddress();
    }, [latitude, longitude]);

    return { address, loading, error };
};

/**
 * Hook to convert GeoPoint to address
 */
export const useGeocodeFromGeoPoint = (geoPoint: GeoPoint | null): UseGeocodeReturn => {
    const latitude = geoPoint?.latitude || null;
    const longitude = geoPoint?.longitude || null;

    return useGeocode(latitude, longitude);
};