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

/**
 * A JS Date from what pages pass in: a Date, millis, an ISO string, or a Firestore Timestamp
 * (client `toDate()`, or the `{seconds}` / `{_seconds}` shape from callables). Timestamps used to
 * fail `new Date(ts)`, so their dates showed blank and logged "Invalid date" (BUG-050).
 */
const toJsDate = (date) => {
    if (date && typeof date.toDate === "function") return date.toDate();
    const seconds = date?.seconds ?? date?._seconds;
    if (typeof seconds === "number") return new Date(seconds * 1000);
    return new Date(date);
};

export const formatDate = (date) => {
    if (!date) return null; // or return a default value, e.g., 'Unknown'

    const d = toJsDate(date);
    if (!isValid(d)) {
        console.error('Invalid date:', date);
        return null; // or return a default value, e.g., 'Invalid date'
    }

    return format(d, 'MMM do, yyyy');
};


export const formatTime = (date) => {
    if (!date) return null; // or return a default value, e.g., 'Unknown'

    const d = toJsDate(date);
    return isValid(d) ? format(d, 'HH:mm') : null; // format() throws on an invalid date
};

export const convertTimestamp = (firestoreTimestamp) => {
    if (!firestoreTimestamp || typeof firestoreTimestamp.seconds !== 'number' || typeof firestoreTimestamp.nanoseconds !== 'number') {
        return "Invalid Firestore timestamp object";
    }
    return new Date(firestoreTimestamp.seconds * 1000 + firestoreTimestamp.nanoseconds / 1e6);
};
