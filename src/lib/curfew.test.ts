import { describe, it, expect, afterEach, vi } from "vitest";
import {
    parseDurationToMinutes,
    totalDurationMinutes,
    timeStrToMinutes,
    minutesToTimeStr,
    latestStartMinutes,
    nowMinutesIfSameDay,
    validateBookingTime,
    CURFEW_END_MIN,
} from "./curfew";

describe("parseDurationToMinutes", () => {
    it("parses hours, minutes, and combined forms", () => {
        expect(parseDurationToMinutes("2h")).toBe(120);
        expect(parseDurationToMinutes("45min")).toBe(45);
        expect(parseDurationToMinutes("2h 30min")).toBe(150);
        expect(parseDurationToMinutes("1h30min")).toBe(90);
    });
    it("is tolerant of empty or junk input", () => {
        expect(parseDurationToMinutes("")).toBe(0);
        expect(parseDurationToMinutes("soon")).toBe(0);
    });
    it("sums a services list", () => {
        expect(totalDurationMinutes([{ duration: "1h" }, { duration: "30min" }])).toBe(90);
    });
});

describe("time helpers", () => {
    it("round-trips minutes and HH:mm", () => {
        expect(timeStrToMinutes("20:30")).toBe(1230);
        expect(minutesToTimeStr(1230)).toBe("20:30");
        expect(minutesToTimeStr(600)).toBe("10:00");
    });
    it("returns NaN for malformed times", () => {
        expect(Number.isNaN(timeStrToMinutes("99:99"))).toBe(true);
        expect(Number.isNaN(timeStrToMinutes("abc"))).toBe(true);
    });
    it("computes the latest start for a duration", () => {
        expect(latestStartMinutes(120)).toBe(CURFEW_END_MIN - 120); // 20:00
    });
});

describe("nowMinutesIfSameDay", () => {
    afterEach(() => vi.useRealTimers());
    it("returns wall-clock minutes when the date is today, null otherwise", () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 6, 25, 14, 30)); // local 14:30 on 2026-07-25
        expect(nowMinutesIfSameDay("2026-07-25")).toBe(14 * 60 + 30);
        expect(nowMinutesIfSameDay("2026-07-26")).toBeNull();
    });
});

describe("validateBookingTime (finish-by / services)", () => {
    const future = "2026-08-01"; // not today, so the past-time check never fires

    it("allows a start whose end lands exactly on 22:00 (inclusive)", () => {
        expect(validateBookingTime({ dateStr: future, timeStr: "20:00", durationMin: 120, mode: "finish-by" }))
            .toEqual({ ok: true });
    });
    it("blocks a start whose end passes 22:00", () => {
        const r = validateBookingTime({ dateStr: future, timeStr: "21:30", durationMin: 120, mode: "finish-by" });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/finish by 10:00 PM/i);
    });
    it("blocks a basket too long to ever finish by 22:00", () => {
        const r = validateBookingTime({ dateStr: future, timeStr: "09:00", durationMin: 24 * 60, mode: "finish-by" });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/too long/i);
    });
    it("rejects a malformed time", () => {
        const r = validateBookingTime({ dateStr: future, timeStr: "", durationMin: 60, mode: "finish-by" });
        expect(r.ok).toBe(false);
    });
});

describe("validateBookingTime (start-by / physical consultation)", () => {
    const future = "2026-08-01";

    it("allows a start at exactly 22:00", () => {
        expect(validateBookingTime({ dateStr: future, timeStr: "22:00", mode: "start-by" })).toEqual({ ok: true });
    });
    it("blocks a start after 22:00", () => {
        const r = validateBookingTime({ dateStr: future, timeStr: "22:30", mode: "start-by" });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/start by 10:00 PM/i);
    });
});

describe("validateBookingTime (6 AM opening bound)", () => {
    const future = "2026-08-01";

    it("blocks a service start before 6:00 AM", () => {
        const r = validateBookingTime({ dateStr: future, timeStr: "05:30", durationMin: 60, mode: "finish-by" });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/open at 6:00 AM/i);
    });
    it("blocks a physical consultation start before 6:00 AM", () => {
        const r = validateBookingTime({ dateStr: future, timeStr: "05:00", mode: "start-by" });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/open at 6:00 AM/i);
    });
    it("allows a start at exactly 6:00 AM", () => {
        expect(validateBookingTime({ dateStr: future, timeStr: "06:00", durationMin: 60, mode: "finish-by" }))
            .toEqual({ ok: true });
        expect(validateBookingTime({ dateStr: future, timeStr: "07:00", mode: "start-by" }))
            .toEqual({ ok: true });
    });
});

describe("validateBookingTime (same-day past time)", () => {
    afterEach(() => vi.useRealTimers());
    it("blocks a time already in the past today", () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 6, 25, 14, 0)); // 14:00 today
        const r = validateBookingTime({ dateStr: "2026-07-25", timeStr: "10:00", durationMin: 60, mode: "finish-by" });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/already passed/i);
    });
});
