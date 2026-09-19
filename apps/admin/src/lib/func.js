import { format, isValid } from 'date-fns';
import toast from "react-hot-toast";

export const handleCopy = async (text) => {
    try {
        await navigator.clipboard.writeText(text);
        toast.success("Copied!!!");

        // setCopied(true);

        // setTimeout(() => setCopied(false), 2000); // Reset copied state after 2 seconds
    } catch (error) {
        toast.error("Failed to copy text: ", error);
    }
};

export function formatPrice(amount) {
    return new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "NGN",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
    }).format(amount);
}

export const formatDate = (date) => {
    if (!date) return null; // or return a default value, e.g., 'Unknown'

    if (!isValid(new Date(date))) {
        console.error('Invalid date:', date);
        return null; // or return a default value, e.g., 'Invalid date'
    }

    return format(date, 'MMM do, yyyy');
};


export const formatTime = (date) => {
    if (!date) return null; // or return a default value, e.g., 'Unknown'

    return format(date, 'HH:mm');
};

export const convertTimestamp = (firestoreTimestamp) => {
    if (!firestoreTimestamp || typeof firestoreTimestamp.seconds !== 'number' || typeof firestoreTimestamp.nanoseconds !== 'number') {
        return "Invalid Firestore timestamp object";
    }
    return new Date(firestoreTimestamp.seconds * 1000 + firestoreTimestamp.nanoseconds / 1e6);
};
