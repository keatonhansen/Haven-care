import { describe, expect, it } from "vitest";
import {
  awayAt, coversWhole, daysAway, hospitalTrend, monthBuckets, openChecks, overlaps, validateEnd, validateLeave, windowInstant,
} from "./residentLeavesLogic";

const NOW = "2026-11-10T18:00:00.000Z";

describe("validateLeave", () => {
  it("accepts a normal transfer", () => {
    expect(validateLeave({ reason: "Fall", outAt: "2026-11-10T15:00:00.000Z", expectedReturn: "2026-11-12" }, NOW)).toBeNull();
  });
  it("rejects missing reason, future departure and return before leaving", () => {
    expect(validateLeave({ reason: " ", outAt: "2026-11-10T15:00:00.000Z" }, NOW)).toMatch(/reason/);
    expect(validateLeave({ reason: "x", outAt: "2026-11-11T15:00:00.000Z" }, NOW)).toMatch(/future/);
    expect(validateLeave({ reason: "x", outAt: "2026-11-10T15:00:00.000Z", expectedReturn: "2026-11-01" }, NOW)).toMatch(/before/);
    expect(validateLeave({ reason: "x", outAt: "nope" }, NOW)).toMatch(/when they left/);
  });
  it("allows an evening departure expected back the same local day", () => {
    // 9 PM Mountain on Nov 9 is Nov 10 UTC
    expect(validateLeave({ reason: "x", outAt: "2026-11-10T04:00:00.000Z", expectedReturn: "2026-11-09" }, NOW)).toBeNull();
  });
});

describe("validateEnd", () => {
  it("must be after leaving and not in the future", () => {
    expect(validateEnd("2026-11-08T10:00:00.000Z", "2026-11-07T10:00:00.000Z", NOW)).toMatch(/before/);
    expect(validateEnd("2026-11-08T10:00:00.000Z", "2026-11-12T10:00:00.000Z", NOW)).toMatch(/future/);
    expect(validateEnd("2026-11-08T10:00:00.000Z", "2026-11-09T10:00:00.000Z", NOW)).toBeNull();
  });
});

describe("time away", () => {
  const leave = { outAt: "2026-11-08T10:00:00.000Z", endedAt: "2026-11-09T20:00:00.000Z" };
  it("detects overlap and coverage", () => {
    expect(overlaps(leave, "2026-11-09T14:00:00.000Z", "2026-11-09T22:00:00.000Z")).toBe(true);
    expect(overlaps(leave, "2026-11-09T22:00:00.000Z", "2026-11-10T06:00:00.000Z")).toBe(false);
    expect(overlaps({ outAt: leave.outAt }, "2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z")).toBe(true);
    expect(coversWhole(leave, "2026-11-08T14:00:00.000Z", "2026-11-08T22:00:00.000Z")).toBe(true);
    expect(coversWhole(leave, "2026-11-09T14:00:00.000Z", "2026-11-09T22:00:00.000Z")).toBe(false);
  });
  it("knows which med doses fall while away", () => {
    // Mountain time (UTC-7 = offset 420): 8 AM local Nov 9 is 15:00 UTC, bedtime 9 PM is 04:00 UTC next day
    const morning = windowInstant("2026-11-09", "morning", 420)!;
    const bedtime = windowInstant("2026-11-09", "bedtime", 420)!;
    expect(morning).toBe("2026-11-09T15:00:00.000Z");
    expect(awayAt(leave, morning)).toBe(true);
    expect(awayAt(leave, bedtime)).toBe(false);
    expect(windowInstant("2026-11-09", "prn", 420)).toBeNull();
  });
  it("measures days away", () => {
    expect(daysAway(leave.outAt, leave.endedAt)).toBe(1.4);
  });
});

describe("openChecks", () => {
  it("lists unfinished return checks only after a return", () => {
    expect(openChecks({ status: "out" })).toEqual([]);
    expect(openChecks({ status: "returned", reassessed: true })).toEqual(["medsReconciled", "familyNotifiedOnReturn"]);
    expect(openChecks({ status: "returned", reassessed: true, medsReconciled: true, familyNotifiedOnReturn: true })).toEqual([]);
  });
});

describe("monthBuckets", () => {
  it("builds local month ranges ending this month", () => {
    const b = monthBuckets("2026-01-15", 2, 420);
    expect(b.map((m) => m.label)).toEqual(["Dec 25", "Jan 26"]);
    expect(b[1].start).toBe("2026-01-01T07:00:00.000Z");
    expect(b[1].end).toBe("2026-02-01T07:00:00.000Z");
  });
});

describe("hospitalTrend", () => {
  const months = [
    { label: "Oct", start: "2026-10-01T00:00:00.000Z", end: "2026-11-01T00:00:00.000Z" },
    { label: "Nov", start: "2026-11-01T00:00:00.000Z", end: "2026-12-01T00:00:00.000Z" },
  ];
  it("counts transfers, readmissions, leaves and the rate", () => {
    const trend = hospitalTrend([
      { leadId: "a", kind: "hospital", outAt: "2026-10-05T00:00:00.000Z", endedAt: "2026-10-08T00:00:00.000Z", status: "returned" },
      // Readmitted 20 days later
      { leadId: "a", kind: "er", outAt: "2026-10-28T00:00:00.000Z", endedAt: "2026-10-28T06:00:00.000Z", status: "returned" },
      { leadId: "b", kind: "hospital", outAt: "2026-11-03T00:00:00.000Z", status: "out" },
      { leadId: "c", kind: "leave", outAt: "2026-11-04T00:00:00.000Z", status: "out" },
      // A leave is not a hospital stay, so a transfer after it is not a readmission
      { leadId: "c", kind: "hospital", outAt: "2026-11-20T00:00:00.000Z", status: "out" },
    ], months, 20);
    expect(trend.months[0]).toMatchObject({ transfers: 2, admissions: 1, erVisits: 1, readmissions: 1, leaves: 0, ratePer100: 10 });
    expect(trend.months[1]).toMatchObject({ transfers: 2, readmissions: 0, leaves: 1 });
    expect(trend.totals).toMatchObject({ transfers: 4, readmissions: 1, avgHospitalDays: 3, ratePer100: 10 });
  });
  it("returns null rates with no census", () => {
    expect(hospitalTrend([], months, 0).totals.ratePer100).toBeNull();
  });
});
