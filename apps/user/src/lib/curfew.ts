// Booking curfew rules. The curfew runs 10:00 PM to 6:00 AM, so bookings are
// only allowed within the 6:00 AM to 10:00 PM window in the app's market
// (Nigeria, WAT). Comparing wall-clock "HH:mm" values is timezone agnostic; only
// the "is it in the past?" check reads the device clock.
// See docs/specs/0002-booking-curfew.md.

/** 22:00, inclusive. A booking that ends (or starts) exactly at 22:00 is allowed. */
export const CURFEW_END_MIN = 22 * 60;

/** 06:00, inclusive. Bookings open at 6:00 AM; the curfew covers everything before it. */
export const DAY_START_MIN = 6 * 60;

/** "2h" | "45min" | "2h 30min" -> total minutes. Tolerant of missing pieces. */
export function parseDurationToMinutes(duration: string): number {
    if (!duration) return 0;
    let minutes = 0;
    const h = duration.match(/(\d+)\s*h/);
    if (h) minutes += parseInt(h[1], 10) * 60;
    const m = duration.match(/(\d+)\s*min/);
    if (m) minutes += parseInt(m[1], 10);
    return minutes;
}

/** Sum the durations of a cart/services list. */
export function totalDurationMinutes(items: { duration: string }[]): number {
    return items.reduce((sum, it) => sum + parseDurationToMinutes(it.duration), 0);
}

/** "20:30" -> 1230. Returns NaN on a malformed value. */
export function timeStrToMinutes(t: string): number {
    const m = /^(\d{1,2}):(\d{2})$/.exec((t ?? "").trim());
    if (!m) return NaN;
    const hours = parseInt(m[1], 10);
    const mins = parseInt(m[2], 10);
    if (hours > 23 || mins > 59) return NaN;
    return hours * 60 + mins;
}

/** 1230 -> "20:30". Clamps into a valid day range. */
export function minutesToTimeStr(total: number): string {
    const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(total)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Latest start (in minutes) so that start + duration <= 22:00. May be negative. */
export function latestStartMinutes(durationMin: number): number {
    return CURFEW_END_MIN - durationMin;
}

/**
 * Earliest bookable start (in minutes) for a date: 06:00, or the current time
 * if the date is today and later than 06:00 (can't book in the past).
 */
export function earliestStartMinutes(dateStr: string): number {
    const now = nowMinutesIfSameDay(dateStr);
    return now !== null ? Math.max(DAY_START_MIN, now) : DAY_START_MIN;
}

/**
 * Current wall-clock minutes if `dateStr` ("YYYY-MM-DD") is today, else null.
 * Uses the device clock (assumed WAT for this market).
 */
export function nowMinutesIfSameDay(dateStr: string): number | null {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
        now.getDate(),
    ).padStart(2, "0")}`;
    if (dateStr !== today) return null;
    return now.getHours() * 60 + now.getMinutes();
}

export type CurfewResult = { ok: true } | { ok: false; reason: string };

/**
 * The single validator both booking pages call on submit.
 *  - 'finish-by' (services): start + duration must be <= 22:00.
 *  - 'start-by'  (physical consultations): start must be <= 22:00.
 * Also blocks a time already in the past when the date is today.
 */
export function validateBookingTime(args: {
    dateStr: string;
    timeStr: string;
    durationMin?: number;
    mode: "finish-by" | "start-by";
}): CurfewResult {
    const { dateStr, timeStr, durationMin = 0, mode } = args;

    const start = timeStrToMinutes(timeStr);
    if (Number.isNaN(start)) return { ok: false, reason: "Please pick a valid time." };

    const now = nowMinutesIfSameDay(dateStr);
    if (now !== null && start < now) {
        return { ok: false, reason: "That time has already passed. Pick a later time." };
    }

    if (start < DAY_START_MIN) {
        return { ok: false, reason: "Bookings open at 6:00 AM. Pick a later time." };
    }

    if (mode === "finish-by") {
        const latest = latestStartMinutes(durationMin);
        if (latest < DAY_START_MIN) {
            return {
                ok: false,
                reason: "These services are too long to fit the 6:00 AM to 10:00 PM window. Remove some or pick another day.",
            };
        }
        if (start > latest) {
            return {
                ok: false,
                reason: `Bookings must finish by 10:00 PM. Latest start for these services is ${minutesToTimeStr(
                    latest,
                )}.`,
            };
        }
        return { ok: true };
    }

    // 'start-by'
    if (start > CURFEW_END_MIN) {
        return { ok: false, reason: "Physical consultations must start by 10:00 PM." };
    }
    return { ok: true };
}
