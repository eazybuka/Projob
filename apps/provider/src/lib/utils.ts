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


export const formatPathname = (pathname: string) => {
  return pathname
      .split('/')
      .filter((segment: string | never[]) => segment.length > 0)
      .map((segment: string) => segment.charAt(0).toUpperCase() + segment.slice(1))
      .join(' ');
};



export function formatDate(date: Date | undefined) {
  if (!date) {
    return ""
  }
  return date.toLocaleDateString("en-US", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  })
}

 export function isValidDate(date: Date | undefined) {
  if (!date) {
    return false
  }
  return !isNaN(date.getTime())
}


// src/utils/googleVisionOCR.ts
// Google Cloud Vision OCR utility functions

import { getFunctions } from "firebase/functions";
import { httpsCallable } from "@/lib/callable";

/**
 * Format extracted date string to YYYY-MM-DD
 */
export const formatDocumentDate = (dateString: string): string => {
    try {
        const cleaned = dateString.replace(/[^\d]/g, '');

        // MM/YY format (e.g., "01/19")
        if (cleaned.length === 4) {
            const month = cleaned.substring(0, 2);
            const year = '20' + cleaned.substring(2, 4);
            const monthNum = parseInt(month);
            const yearNum = parseInt(year);

            if (monthNum < 1 || monthNum > 12) return dateString;

            const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
            return `${year}-${month}-${daysInMonth.toString().padStart(2, '0')}`;
        }

        // DD/MM/YY or MM/DD/YY (6 digits)
        if (cleaned.length === 6) {
            const part1 = parseInt(cleaned.substring(0, 2));
            const part2 = parseInt(cleaned.substring(2, 4));

            if (part1 > 12) {
                // Day first (DD/MM/YY)
                return `20${cleaned.substring(4, 6)}-${cleaned.substring(2, 4)}-${cleaned.substring(0, 2)}`;
            } else if (part2 > 12) {
                // Month first (MM/DD/YY)
                return `20${cleaned.substring(4, 6)}-${cleaned.substring(0, 2)}-${cleaned.substring(2, 4)}`;
            } else {
                // Ambiguous - default to DD/MM/YY (common in Nigeria)
                return `20${cleaned.substring(4, 6)}-${cleaned.substring(2, 4)}-${cleaned.substring(0, 2)}`;
            }
        }

        // Full date (8 digits)
        if (cleaned.length === 8) {
            const firstFour = parseInt(cleaned.substring(0, 4));

            if (firstFour >= 1900 && firstFour <= 2100) {
                // YYYY-MM-DD
                return `${cleaned.substring(0, 4)}-${cleaned.substring(4, 6)}-${cleaned.substring(6, 8)}`;
            }

            const part1 = parseInt(cleaned.substring(0, 2));
            if (part1 > 12) {
                // DD/MM/YYYY
                return `${cleaned.substring(4, 8)}-${cleaned.substring(2, 4)}-${cleaned.substring(0, 2)}`;
            } else {
                // MM/DD/YYYY or DD/MM/YYYY (ambiguous - default DD/MM/YYYY)
                return `${cleaned.substring(4, 8)}-${cleaned.substring(2, 4)}-${cleaned.substring(0, 2)}`;
            }
        }

        return dateString;
    } catch (error) {
        console.error('Date formatting error:', error);
        return dateString;
    }
};

/**
 * Extract date from text using regex patterns
 */
export const extractDateFromText = (text: string): string | null => {
    console.log('🔍 Extracting date from text');

    // Expiry-specific patterns
    const expiryPatterns = [
        /(?:exp(?:iry)?\.?\s*(?:date)?\.?\s*:?\s*)(\d{1,2}[\s/-]*\d{1,2}(?:[\s/-]*\d{2,4})?)/gi,
        /(?:valid\s+until|expires?|expiry)[\s:]+(\d{1,2}[\s/-]*\d{1,2}(?:[\s/-]*\d{2,4})?)/gi,
    ];

    for (const pattern of expiryPatterns) {
        const matches = text.matchAll(pattern);
        for (const match of matches) {
            if (match[1]) {
                const formatted = formatDocumentDate(match[1]);
                const date = new Date(formatted);
                const tenYearsAgo = new Date();
                tenYearsAgo.setFullYear(tenYearsAgo.getFullYear() - 10);

                if (date >= tenYearsAgo && !isNaN(date.getTime())) {
                    console.log('✅ Found valid expiry date:', formatted);
                    return formatted;
                }
            }
        }
    }

    // Fallback: all date patterns
    const allDatePattern = /(\d{1,2}[\s/-]+\d{1,2}(?:[\s/-]+\d{2,4})?)/g;
    const allMatches = [...text.matchAll(allDatePattern)];

    if (allMatches.length > 0) {
        const dates = allMatches
            .map(match => formatDocumentDate(match[0]))
            .filter(date => {
                const d = new Date(date);
                const tenYearsAgo = new Date();
                tenYearsAgo.setFullYear(tenYearsAgo.getFullYear() - 10);
                return d >= tenYearsAgo && !isNaN(d.getTime());
            })
            .sort((a, b) => new Date(b).getTime() - new Date(a).getTime());

        if (dates.length > 0) {
            console.log('✅ Found date:', dates[0]);
            return dates[0];
        }
    }

    console.log('❌ No valid date found');
    return null;
};

/**
 * Perform OCR using Google Cloud Vision API via Firebase Function
 */
export const performOCR = async (
    file: File,
    setExpiryDate: (date: string) => void,
    setIsExtractingDate: (loading: boolean) => void,
    toast: any
): Promise<void> => {
    setIsExtractingDate(true);
    toast.info('Extracting expiry date using Google Vision AI...');

    try {
        // Convert file to base64
        const base64String = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const result = reader.result as string;
                const base64 = result.split(',')[1];
                resolve(base64);
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });

        console.log('📤 Calling Cloud Function: extractDateFromDocument');

        // Initialize Firebase Functions
        const functions = getFunctions();
        const extractDateFunction = httpsCallable(functions, 'extractDateFromDocument');

        // Call the function
        const result = await extractDateFunction({ imageBase64: base64String });

        const data = result.data as {
            success: boolean;
            text: string;
            /** The function's pick for the expiry date (YYYY-MM-DD), see functions/src/shared/document-dates.ts. */
            expiryDate?: string | null;
            dates: string[];
            message: string;
        };

        console.log('📥 Cloud Function Response:', data.message);

        if (!data.success || !data.text) {
            toast.error('Could not read this document. Please enter the expiry date manually.');
            return;
        }

        // The server parses month names, the passport MRZ and expiry labels.
        if (data.expiryDate) {
            const date = new Date(`${data.expiryDate}T00:00:00`);
            setExpiryDate(data.expiryDate);
            if (date <= new Date()) {
                toast.warning(`Expiry date read as ${date.toLocaleDateString()}: this document looks expired.`);
            } else {
                toast.success(`Expiry date found: ${date.toLocaleDateString()}`);
            }
            return;
        }
        if ('expiryDate' in data) {
            // The server read the document and found no expiry (e.g. a NIN slip, which has none);
            // its other dates are birth/issue dates, so don't guess from them.
            toast.warning('No expiry date found on this document. Please enter it manually.');
            return;
        }

        // Older deployments of the function only return raw dates.
        if (data.dates && data.dates.length > 0) {
            console.log('📅 Dates found:', data.dates);

            for (const dateStr of data.dates) {
                const formatted = formatDocumentDate(dateStr);
                const date = new Date(formatted);

                if (!isNaN(date.getTime())) {
                    setExpiryDate(formatted);
                    const isExpired = date <= new Date();

                    if (isExpired) {
                        toast.warning(`Extracted: ${date.toLocaleDateString()} (Document appears expired)`);
                    } else {
                        toast.success(`Expiry date extracted: ${date.toLocaleDateString()}`);
                    }
                    return;
                }
            }
        }

        // Fallback: manual extraction from full text
        const extractedDate = extractDateFromText(data.text);

        if (extractedDate) {
            setExpiryDate(extractedDate);
            const dateObj = new Date(extractedDate);
            const isExpired = dateObj <= new Date();

            if (isExpired) {
                toast.warning(`Extracted: ${dateObj.toLocaleDateString()} (Document appears expired)`);
            } else {
                toast.success(`Expiry date extracted: ${dateObj.toLocaleDateString()}`);
            }
        } else {
            toast.warning('Could not find expiry date. Please enter manually.');
        }
    } catch (error: any) {
        console.error('❌ OCR Error:', error);

        if (error.code === 'unauthenticated') {
            toast.error('Authentication required. Please log in.');
        } else if (error.code === 'not-found') {
            toast.error('OCR service not available. Please contact support.');
        } else {
            toast.error('Failed to extract date. Please enter manually.');
        }
    } finally {
        setIsExtractingDate(false);
    }
};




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
export const getShortLocation = (address: LocationAddress): string => {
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
export const getDetailedLocation = (address: LocationAddress): string => {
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