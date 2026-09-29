/**
 * Booked-call window contract — the client-side counterpart to the gate enforced
 * server-side in `functions/src/index.ts`'s `getStreamVideoToken` (which duplicates
 * this math rather than importing it, since `functions` isn't wired to this
 * workspace package). Keep the WAT offset and grace period in sync on both sides if
 * either changes.
 *
 * A consultation only has a call window while it's still within its booked slot:
 * from a short grace period before `preferredDate`/`preferredTime`, through the
 * booked `hours`. Outside that window neither app should even attempt to mint a
 * call token.
 */
const WAT_OFFSET = "+01:00"; // West Africa Time, fixed (no DST)

/** Minutes a participant may join before the booked start time. */
export const CALL_JOIN_EARLY_GRACE_MIN = 10;

/** Minutes a participant must wait before claiming a no-show resolution. */
export const CONSULTATION_NO_SHOW_WAIT_MINUTES = 10;

/** Minutes past scheduled start before provider is considered late and 25% refund policy applies. */
export const CONSULTATION_PROVIDER_LATE_MINUTES_THRESHOLD = 15;

/** Percentage refunded to client when provider is 15+ minutes late and extension is declined. */
export const CONSULTATION_PROVIDER_LATE_REFUND_PERCENT = 25;

/** Minutes a participant must wait before claiming physical consultation no-show resolution. */
export const PHYSICAL_CONSULTATION_NO_SHOW_WAIT_MINUTES = 15;

/** Maximum distance (in km) provider can be from destination to claim client no-show. */
export const PHYSICAL_NO_SHOW_MAX_DISTANCE_KM = 1.0;

/** Hours after which an untouched physical booking is marked mutually abandoned. */
export const PHYSICAL_MUTUAL_ABANDON_HOURS = 2;

/** Parses a "YYYY-MM-DD" date (or the date portion of an ISO string) + "HH:MM" time as a WAT instant. */
export function watInstant(dateInput: string, timeStr: string): Date | null {
    if (!dateInput || !timeStr) return null;
    const datePart = dateInput.slice(0, 10);
    const tm = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !tm) return null;
    const hh = tm[1].padStart(2, "0");
    const d = new Date(`${datePart}T${hh}:${tm[2]}:00${WAT_OFFSET}`);
    return isNaN(d.getTime()) ? null : d;
}

export type CallWindow = { startMs: number; endMs: number };

/**
 * The booked call window, or null when the order's date/time can't be parsed
 * (legacy data) — callers should treat null as "don't gate" rather than blocking.
 */
export function consultationCallWindow(
    preferredDate: string | undefined,
    preferredTime: string | undefined,
    hours: number
): CallWindow | null {
    const start = watInstant(preferredDate || "", preferredTime || "");
    if (!start) return null;
    const startMs = start.getTime();
    const durationMs = Math.max(hours, 0) * 60 * 60 * 1000;
    return {
        startMs: startMs - CALL_JOIN_EARLY_GRACE_MIN * 60 * 1000,
        endMs: startMs + durationMs,
    };
}
