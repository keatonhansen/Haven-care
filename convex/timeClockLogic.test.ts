import { describe, expect, it } from "vitest";
import {
  breakMinutes, decimalHours, formatMinutes, isMissedClockOut, lateMinutes, localDate, nocMinutes, payPeriodFor,
  periodTotals, shiftWindow, weekStartFor, workedMinutes,
} from "./timeClockLogic.ts";

const MT = 420; // Mountain standard time, getTimezoneOffset()

// Local Mountain time "YYYY-MM-DDTHH:MM" → ISO UTC
const mt = (local: string) => new Date(Date.parse(`${local}:00Z`) + MT * 60_000).toISOString();

describe("NOC differential", () => {
  it("counts only 6pm–6am for a full night shift", () => {
    expect(nocMinutes({ clockInAt: mt("2026-11-02T18:00"), clockOutAt: mt("2026-11-03T06:30"), breaks: [] }, 0, MT)).toBe(720);
  });
  it("counts the evening part of a swing shift", () => {
    expect(nocMinutes({ clockInAt: mt("2026-11-02T14:00"), clockOutAt: mt("2026-11-02T22:30"), breaks: [] }, 0, MT)).toBe(270);
  });
  it("is zero for a day shift", () => {
    expect(nocMinutes({ clockInAt: mt("2026-11-02T07:00"), clockOutAt: mt("2026-11-02T15:30"), breaks: [] }, 0, MT)).toBe(0);
  });
  it("counts early-morning hours before 6am", () => {
    expect(nocMinutes({ clockInAt: mt("2026-11-02T04:00"), clockOutAt: mt("2026-11-02T12:00"), breaks: [] }, 0, MT)).toBe(120);
  });
  it("subtracts breaks taken during the night", () => {
    const p = {
      clockInAt: mt("2026-11-02T22:00"), clockOutAt: mt("2026-11-03T06:00"),
      breaks: [{ startAt: mt("2026-11-03T02:00"), endAt: mt("2026-11-03T02:30") }],
    };
    expect(nocMinutes(p, 0, MT)).toBe(450);
  });
  it("prorates a manual break", () => {
    const p = { clockInAt: mt("2026-11-02T14:00"), clockOutAt: mt("2026-11-02T22:00"), breaks: [], manualBreakMinutes: 60 };
    // 4h of night in an 8h shift, so half the break comes out of NOC
    expect(nocMinutes(p, 0, MT)).toBe(210);
  });
});

describe("pay periods", () => {
  it("finds the bi-weekly period containing a day", () => {
    expect(payPeriodFor("2026-01-05")).toEqual({ start: "2026-01-05", end: "2026-01-18" });
    expect(payPeriodFor("2026-01-18")).toEqual({ start: "2026-01-05", end: "2026-01-18" });
    expect(payPeriodFor("2026-01-19")).toEqual({ start: "2026-01-19", end: "2026-02-01" });
    expect(payPeriodFor("2025-12-31")).toEqual({ start: "2025-12-22", end: "2026-01-04" });
  });
  it("finds the Monday of a week", () => {
    expect(weekStartFor("2026-10-25")).toBe("2026-10-19"); // Sunday
    expect(weekStartFor("2026-10-19")).toBe("2026-10-19");
  });
});

describe("local time", () => {
  it("uses the facility's calendar day, not UTC", () => {
    // 11pm Mountain on Oct 24 is 05:00 UTC Oct 25 (using a fixed -7 offset)
    expect(localDate(Date.parse("2026-10-25T05:00:00Z"), MT)).toBe("2026-10-24");
  });
  it("handles overnight shifts", () => {
    const w = shiftWindow("2026-10-24", "22:00", "06:00", MT);
    expect(new Date(w.startMs).toISOString()).toBe("2026-10-25T05:00:00.000Z");
    expect((w.endMs - w.startMs) / 3_600_000).toBe(8);
  });
});

describe("worked time", () => {
  const punch = {
    clockInAt: "2026-10-20T14:00:00Z",
    clockOutAt: "2026-10-20T22:30:00Z",
    breaks: [{ startAt: "2026-10-20T18:00:00Z", endAt: "2026-10-20T18:30:00Z" }],
  };
  it("subtracts unpaid breaks", () => {
    expect(breakMinutes(punch, 0)).toBe(30);
    expect(workedMinutes(punch, 0)).toBe(480);
  });
  it("counts an open punch and open break up to now", () => {
    const now = Date.parse("2026-10-20T19:00:00Z");
    const open = { clockInAt: punch.clockInAt, breaks: [{ startAt: "2026-10-20T18:45:00Z" }] };
    expect(workedMinutes(open, now)).toBe(300 - 15);
  });
  it("prefers a manager's break override", () => {
    expect(workedMinutes({ ...punch, manualBreakMinutes: 60 }, 0)).toBe(450);
  });
  it("flags a forgotten clock-out after 16 hours", () => {
    const open = { clockInAt: "2026-10-20T14:00:00Z", breaks: [] };
    expect(isMissedClockOut(open, Date.parse("2026-10-21T05:00:00Z"))).toBe(false);
    expect(isMissedClockOut(open, Date.parse("2026-10-21T07:00:00Z"))).toBe(true);
  });
});

describe("lateness", () => {
  const start = Date.parse("2026-10-20T14:00:00Z");
  it("allows a 5 minute grace period", () => {
    expect(lateMinutes(start + 5 * 60_000, start)).toBe(0);
    expect(lateMinutes(start + 6 * 60_000, start)).toBe(6);
    expect(lateMinutes(start - 10 * 60_000, start)).toBe(0);
  });
});

describe("overtime", () => {
  it("is calculated per week, not across the whole period", () => {
    const days = [
      ...["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23"].map((date) => ({ date, minutes: 9 * 60 })),
      { date: "2026-10-26", minutes: 8 * 60 },
    ];
    const t = periodTotals(days, "2026-10-19");
    expect(t.weeks[0]).toMatchObject({ minutes: 2700, regular: 2400, overtime: 300 });
    expect(t.weeks[1]).toMatchObject({ minutes: 480, overtime: 0 });
    expect(t.total).toBe(3180);
    expect(t.overtime).toBe(300);
  });
  it("ignores days outside the period", () => {
    expect(periodTotals([{ date: "2026-11-02", minutes: 600 }], "2026-10-19").total).toBe(0);
  });
});

describe("formatting", () => {
  it("formats durations for people and payroll", () => {
    expect(formatMinutes(450)).toBe("7h 30m");
    expect(formatMinutes(45)).toBe("45m");
    expect(formatMinutes(480)).toBe("8h");
    expect(decimalHours(450)).toBe("7.50");
  });
});
