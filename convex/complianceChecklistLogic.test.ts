import { describe, expect, it } from "vitest";
import { fireDrillShiftsMissing, itemStatus, periodFor, previousPeriod, recentPeriods, validateItem, validateSignOff } from "./complianceChecklistLogic.ts";

describe("periodFor", () => {
  it("matches the keys and labels used by the CareSync export", () => {
    expect(periodFor("daily", "2026-11-06")).toMatchObject({ key: "D-2026-11-06", end: "2026-11-06" });
    expect(periodFor("weekly", "2026-11-06")).toMatchObject({ key: "W-2026-45", label: "Week of Nov 2", start: "2026-11-02", end: "2026-11-08" });
    expect(periodFor("monthly", "2026-11-06")).toMatchObject({ key: "M-2026-11", label: "November 2026", end: "2026-11-30" });
    expect(periodFor("quarterly", "2026-11-06")).toMatchObject({ key: "Q-2026-4", label: "Q4 2026", start: "2026-10-01", end: "2026-12-31" });
    expect(periodFor("semiannual", "2026-11-06")).toMatchObject({ key: "H-2026-2", label: "Jul–Dec 2026", end: "2026-12-31" });
    expect(periodFor("annual", "2026-11-06")).toMatchObject({ key: "Y-2026", end: "2026-12-31" });
  });

  it("handles leap years and week-years that cross January", () => {
    expect(periodFor("quarterly", "2028-02-29")).toMatchObject({ key: "Q-2028-1", end: "2028-03-31" });
    expect(periodFor("monthly", "2028-02-10").end).toBe("2028-02-29");
    // Jan 1 2027 is a Friday, so it belongs to the last ISO week of 2026
    expect(periodFor("weekly", "2027-01-01")).toMatchObject({ key: "W-2026-53", start: "2026-12-28", end: "2027-01-03" });
    expect(periodFor("semiannual", "2026-06-30")).toMatchObject({ key: "H-2026-1", end: "2026-06-30" });
  });
});

describe("previous periods", () => {
  it("steps back across year boundaries", () => {
    expect(previousPeriod("daily", "2027-01-01").key).toBe("D-2026-12-31");
    expect(previousPeriod("quarterly", "2027-02-01").key).toBe("Q-2026-4");
    expect(previousPeriod("semiannual", "2027-03-01").key).toBe("H-2026-2");
    expect(previousPeriod("weekly", "2026-11-02").key).toBe("W-2026-44");
    expect(recentPeriods("monthly", "2026-02-15", 3).map((p) => p.key)).toEqual(["M-2026-02", "M-2026-01", "M-2025-12"]);
  });
});

describe("itemStatus", () => {
  const week = periodFor("weekly", "2026-11-04");
  it("is open until the due date, due on it, then overdue", () => {
    expect(itemStatus(week, "2026-11-04", null)).toBe("open");
    expect(itemStatus(week, "2026-11-08", null)).toBe("due_today");
    expect(itemStatus(week, "2026-11-09", null)).toBe("overdue");
  });
  it("uses the sign-off once there is one", () => {
    expect(itemStatus(week, "2026-11-09", "complete")).toBe("complete");
    expect(itemStatus(week, "2026-11-04", "exception")).toBe("exception");
  });
});

describe("validation", () => {
  it("requires a note for an exception", () => {
    expect(validateSignOff("exception", "  ")).toMatch(/what went wrong/);
    expect(validateSignOff("exception", "Spare badges issued")).toBeNull();
    expect(validateSignOff("complete", undefined)).toBeNull();
  });
  it("requires a title, category and owner", () => {
    const ok = { title: "Exit lights", ruleRef: "R432-270-25", category: "Environment", ownerRole: "Maintenance" };
    expect(validateItem(ok)).toBeNull();
    expect(validateItem({ ...ok, title: " " })).toMatch(/title/);
    expect(validateItem({ ...ok, ownerRole: "" })).toMatch(/responsible/);
  });
});

describe("fireDrillShiftsMissing", () => {
  it("needs every shift unless the drill covered all of them", () => {
    expect(fireDrillShiftsMissing(["day", "night"])).toEqual(["evening"]);
    expect(fireDrillShiftsMissing(["all"])).toEqual([]);
    expect(fireDrillShiftsMissing([])).toEqual(["day", "evening", "night"]);
  });
});
