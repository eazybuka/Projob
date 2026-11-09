import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { GeoPoint } from 'firebase/firestore';


export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** "1 Lesson", "3 Lessons": count plus the word, pluralised with an "s". */
export function plural(count: number, word: string): string {
  return `${count} ${count === 1 ? word : `${word}s`}`
}




export const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    // Haversine formula to calculate distance between two coordinates in meters
    const R = 6371e3; // Earth's radius in meters
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;

    const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
        Math.cos(φ1) * Math.cos(φ2) *
        Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // Distance in meters
};


/**
 * Location interface for structured address data
 */
export interface LocationAddress {
    formattedAddress: string;
    state: string;
    lga?: string; // Local Government Area
    city?: string;
    country: string;
    locality?: string;
}

/**
 * Cache for geocoding results to reduce API calls
 */
const geocodingCache = new Map<string, LocationAddress>();

/**
 * Generate cache key from coordinates
 */
const getCacheKey = (latitude: number, longitude: number): string => {
    // Round to 4 decimal places (~11m precision) for cache efficiency
    const lat = latitude.toFixed(4);
    const lng = longitude.toFixed(4);
    return `${lat},${lng}`;
};

/**
 * Convert coordinates to address using Nominatim (OpenStreetMap)
 * FREE - No API key required
 */
export const reverseGeocode = async (
    latitude: number,
    longitude: number
): Promise<LocationAddress> => {
    const cacheKey = getCacheKey(latitude, longitude);

    // Check cache first
    if (geocodingCache.has(cacheKey)) {
        return geocodingCache.get(cacheKey)!;
    }

    try {
        // Add small delay to respect rate limit (1 req/sec)
        await new Promise(resolve => setTimeout(resolve, 1100));

        const url = `https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json&addressdetails=1`;

        const response = await fetch(url, {
            headers: {
                'User-Agent': 'EazyBuka/1.0', // Nominatim requires a User-Agent
            },
        });

        if (!response.ok) {
            throw new Error(`Geocoding failed: ${response.statusText}`);
        }

        const data = await response.json();

        const address: LocationAddress = {
            formattedAddress: data.display_name || 'Address not found',
            state: data.address?.state || data.address?.region || 'Unknown State',
            lga: data.address?.county || data.address?.local_government || undefined,
            city: data.address?.city || data.address?.town || data.address?.village || undefined,
            locality: data.address?.suburb || data.address?.neighbourhood || undefined,
            country: data.address?.country || 'Nigeria',
        };

        // Cache the result
        geocodingCache.set(cacheKey, address);

        return address;
    } catch (error) {
        console.error('Nominatim geocoding error:', error);
        throw new Error('Failed to get location address');
    }
};

/**
 * Helper: Convert GeoPoint to address
 */
export const geoPointToAddress = async (geoPoint: GeoPoint): Promise<LocationAddress> => {
    return reverseGeocode(geoPoint.latitude, geoPoint.longitude);
};

/**
 * Helper: Get short location string (e.g., "Ikeja, Lagos")
 */
export const getShortLocation = (address: LocationAddress | null): string => {
    if (!address) return 'Location Unknown';

    const parts = [];

    if (address.city || address.locality) {
        parts.push(address.city || address.locality);
    }

    if (address.state) {
        parts.push(address.state);
    }

    return parts.join(', ') || 'Location Unknown';
};

/**
 * Helper: Get detailed location string (e.g., "Ikeja LGA, Lagos State")
 */
export const getDetailedLocation = (address: LocationAddress | null): string => {
    if (!address) return 'Location Unknown';

    const parts = [];

    if (address.locality) parts.push(address.locality);
    if (address.lga) parts.push(`${address.lga} LGA`);
    if (address.state) parts.push(`${address.state} State`);

    return parts.join(', ') || address.formattedAddress || 'Location Unknown';
};

/**
 * Helper: Clear geocoding cache
 */
export const clearGeocodeCache = (): void => {
    geocodingCache.clear();
};