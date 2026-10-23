// Booking times in West Africa Time, the 10 PM to 6 AM curfew, and the doorstep start code.

import * as crypto from "crypto";

// Doorstep Start-OTP: a code the customer reads off their screen and hands to
// the provider in person to prove the provider is physically on-site before
// a service can be marked started. Must NOT be readable by the provider (see
// orderSecrets below), must expire, and must be rate-limited against guessing.
export const START_OTP_TTL_MS = 72 * 60 * 60 * 1000; // 72h — comfortably covers any scheduled service window
export const START_OTP_MAX_ATTEMPTS = 5;

/**
 * Generate a random 6-digit doorstep start-OTP code.
 * @return {string} A 6-digit numeric code.
 */
export function generateStartOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

// West Africa Time, fixed (no DST). Nigeria market offset used for scheduling and curfew.
export const WAT_OFFSET = "+01:00";

/**
 * Parse a booking's stored preferred date/time (a Firestore Timestamp,
 * Date, or "YYYY-MM-DD" string, plus a "H:MM AM/PM" time string) into a
 * concrete WAT Date instant.
 * @param {any} preferredDate The stored preferred date value.
 * @param {string} preferredTime The stored preferred time string.
 * @return {Date | null} The resolved instant, or null if unparseable.
 */
export function parseServiceDateTime(preferredDate: any, preferredTime: string): Date | null {
  try {
    let datePart = "";
    if (typeof preferredDate === "string") {
      datePart = preferredDate.slice(0, 10);
    } else if (preferredDate?.toDate) {
      const d = preferredDate.toDate();
      const watTime = new Date(d.getTime() + 60 * 60 * 1000);
      datePart = watTime.toISOString().slice(0, 10);
    } else if (preferredDate instanceof Date) {
      const watTime = new Date(preferredDate.getTime() + 60 * 60 * 1000);
      datePart = watTime.toISOString().slice(0, 10);
    } else {
      return null;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;

    if (!preferredTime) {
      const d = new Date(`${datePart}T00:00:00${WAT_OFFSET}`);
      return isNaN(d.getTime()) ? null : d;
    }

    const timeMatch = preferredTime.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!timeMatch) {
      const d = new Date(`${datePart}T00:00:00${WAT_OFFSET}`);
      return isNaN(d.getTime()) ? null : d;
    }

    let hours = parseInt(timeMatch[1], 10);
    const minutes = parseInt(timeMatch[2], 10);
    const meridiem = timeMatch[3]?.toUpperCase();

    if (meridiem === "PM" && hours < 12) hours += 12;
    if (meridiem === "AM" && hours === 12) hours = 0;

    const hh = String(hours).padStart(2, "0");
    const mm = String(minutes).padStart(2, "0");
    const d = new Date(`${datePart}T${hh}:${mm}:00${WAT_OFFSET}`);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

// =============================================================================
// Booking curfew (10 PM to 6 AM). Bookings are only allowed within the 6:00 AM
// to 10:00 PM window in the app's market (Nigeria, WAT). Mirrors src/lib/curfew.ts
// on the client; enforced here so it can't be bypassed.
// See docs/specs/0002-booking-curfew.md.
// =============================================================================
export const CURFEW_END_MIN = 22 * 60; // 22:00, inclusive
export const DAY_START_MIN = 6 * 60; // 06:00, bookings open
// Mirrors packages/shared/src/consultation-window.ts — keep both in sync.
export const CALL_JOIN_EARLY_GRACE_MIN = 10;

/**
 * Parse a duration string like "1h 30min" into total minutes.
 * @param {string} duration The duration string to parse.
 * @return {number} The total minutes, or 0 if unparseable.
 */
export function parseDurationToMinutes(duration: string): number {
  if (!duration) return 0;
  let minutes = 0;
  const h = duration.match(/(\d+)\s*h/);
  if (h) minutes += parseInt(h[1], 10) * 60;
  const m = duration.match(/(\d+)\s*min/);
  if (m) minutes += parseInt(m[1], 10);
  return minutes;
}

/**
 * Format a minutes-since-midnight value as a zero-padded "HH:MM" string.
 * @param {number} total Minutes since midnight, clamped to a valid day.
 * @return {string} The formatted "HH:MM" time string.
 */
export function minutesToTimeStr(total: number): string {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(total)));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

/**
 * Build the exact instant for a WAT wall-clock date + time. `dateInput` may
 * be a plain "YYYY-MM-DD" (service requests) or a full ISO string
 * (consultation metadata).
 * @param {string} dateInput The date, as "YYYY-MM-DD" or a full ISO string.
 * @param {string} timeStr The wall-clock time, as "H:MM" or "HH:MM".
 * @return {Date | null} The resolved WAT instant, or null if unparseable.
 */
export function toWatInstant(dateInput: string, timeStr: string): Date | null {
  if (!dateInput || !timeStr) return null;
  const datePart = dateInput.slice(0, 10);
  const tm = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !tm) return null;
  const hh = tm[1].padStart(2, "0");
  const d = new Date(`${datePart}T${hh}:${tm[2]}:00${WAT_OFFSET}`);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Return a human error message if the booking breaks the curfew, else null.
 *   'finish-by' (services)               → start + durationMin must be <= 22:00
 *   'start-by'  (physical consultations) → start must be <= 22:00
 * Also rejects a time already in the past (beyond a small grace).
 * @param {string} dateInput The booking date, as "YYYY-MM-DD" or a full ISO string.
 * @param {string} timeStr The booking's wall-clock start time.
 * @param {"finish-by" | "start-by"} mode Which curfew boundary to check against.
 * @param {number} [durationMin] The booking duration in minutes (used by "finish-by").
 * @return {string | null} A human-readable violation message, or null if allowed.
 */
export function curfewViolation(
  dateInput: string,
  timeStr: string,
  mode: "finish-by" | "start-by",
  durationMin = 0,
): string | null {
  const tm = /^(\d{1,2}):(\d{2})$/.exec((timeStr || "").trim());
  if (!tm) return "Please provide a valid time.";
  const startMin = parseInt(tm[1], 10) * 60 + parseInt(tm[2], 10);
  if (startMin > 24 * 60 - 1) return "Please provide a valid time.";

  const inst = toWatInstant(dateInput, timeStr);
  if (inst && inst.getTime() < Date.now() - 5 * 60 * 1000) {
    return "That time has already passed.";
  }

  if (startMin < DAY_START_MIN) {
    return "Bookings open at 6:00 AM. Please pick a later time.";
  }

  if (mode === "finish-by") {
    if (startMin + durationMin > CURFEW_END_MIN) {
      return "Bookings must finish by 10:00 PM. Please pick an earlier time.";
    }
  } else if (startMin > CURFEW_END_MIN) {
    return "Physical consultations must start by 10:00 PM.";
  }
  return null;
}
