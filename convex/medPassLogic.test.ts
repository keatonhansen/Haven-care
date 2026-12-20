import { describe, expect, it } from "vitest";
import { minutesIntoDay, minutesIntoDayAt, summarizePass, tallyDoses, windowPhase } from "./medPassLogic.ts";

const DAY = "2026-12-16";
const at = (h: number, m = 0) => h * 60 + m;

describe("windowPhase", () => {
  it("opens an hour before the scheduled time and goes overdue an hour after", () => {
    expect(windowPhase("morning", at(6, 59))).toBe("upcoming");
    expect(windowPhase("morning", at(7))).toBe("due");
    expect(windowPhase("morning", at(9))).toBe("due");
    expect(windowPhase("morning", at(9, 1))).toBe("overdue");
  });
});

describe("tallyDoses + summarizePass", () => {
  const meds = [
    { _id: "a", type: "scheduled", timeWindows: ["morning", "evening"] },
    { _id: "b", type: "scheduled", timeWindows: ["morning"] },
    { _id: "c", type: "prn", timeWindows: ["morning"] },
    { _id: "d", type: "scheduled", timeWindows: ["noon"], endDate: "2026-12-01" }, // order ended
  ];

  it("splits a full day into due now, overdue, and given instead of one big total", () => {
    const tallies = tallyDoses(meds, [{ medicationId: "a", timeWindow: "morning", status: "given" }], DAY);
    // 8:30: morning window open, one of two morning doses given
    expect(summarizePass(tallies, at(8, 30))).toEqual({ scheduled: 3, given: 1, dueNow: 1, overdue: 0, waiting: 2 });
    // 10:00: the morning dose not given is now overdue; evening still upcoming
    expect(summarizePass(tallies, at(10))).toMatchObject({ dueNow: 0, overdue: 1 });
  });

  it("does not call refused or held doses overdue (they are charted)", () => {
    const tallies = tallyDoses(meds, [
      { medicationId: "a", timeWindow: "morning", status: "refused" },
      { medicationId: "b", timeWindow: "morning", status: "held" },
    ], DAY);
    expect(summarizePass(tallies, at(11))).toMatchObject({ overdue: 0, given: 0 });
  });

  it("skips doses while the resident is out", () => {
    const tallies = tallyDoses(meds, [], DAY, (m) => m._id === "b");
    expect(tallies.morning.scheduled).toBe(1);
  });

  it("shows nothing overdue before the first pass of the day", () => {
    expect(summarizePass(tallyDoses(meds, [], DAY), at(5)).overdue).toBe(0);
  });
});

describe("minutesIntoDay", () => {
  it("treats past days as finished and future days as not started", () => {
    const now = new Date(2026, 11, 16, 10, 30);
    expect(minutesIntoDay(DAY, DAY, now)).toBe(630);
    expect(windowPhase("bedtime", minutesIntoDay("2026-12-15", DAY, now))).toBe("overdue");
    expect(windowPhase("morning", minutesIntoDay("2026-12-17", DAY, now))).toBe("upcoming");
  });

  it("reads the staff member's local clock from the timezone offset", () => {
    // 17:30 UTC is 10:30 in Utah (UTC-7, offset +420)
    expect(minutesIntoDayAt(DAY, Date.UTC(2026, 11, 16, 17, 30), 420)).toBe(630);
  });
});
