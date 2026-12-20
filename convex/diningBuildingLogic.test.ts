import { describe, expect, it } from "vitest";
import { addMonths, approvalStale, consultStatus, cycleDay, cycleWeekOf, isSunday, isTherapeuticDiet } from "./diningLogic.ts";
import { drilledShifts, isLate, missingShifts, previousQuarter, quarterOf, waterInRange } from "./buildingLogic.ts";

describe("3-week cycle menu", () => {
  it("maps dates onto the 21-day cycle", () => {
    expect(cycleDay("2026-01-04", "2026-01-04")).toBe(0);
    expect(cycleDay("2026-01-24", "2026-01-04")).toBe(20);
    expect(cycleDay("2026-01-25", "2026-01-04")).toBe(0); // wraps to week 1
    expect(cycleDay("2026-01-03", "2026-01-04")).toBe(20); // before the start still works
    expect(cycleWeekOf(cycleDay("2026-01-12", "2026-01-04"))).toBe(2);
    expect(cycleDay("2026-10-25", "2026-01-04") % 7).toBe(0); // Sunday stays Sunday
  });
  it("only accepts Sunday starts", () => {
    expect(isSunday("2026-10-25")).toBe(true);
    expect(isSunday("2026-10-26")).toBe(false);
  });
  it("needs re-approval after the menu changes", () => {
    expect(approvalStale(null, null)).toBe(true);
    expect(approvalStale("2026-10-01T00:00:00Z", "2026-09-30T00:00:00Z")).toBe(false);
    expect(approvalStale("2026-10-01T00:00:00Z", "2026-10-02T00:00:00Z")).toBe(true);
    expect(approvalStale("2026-10-01T00:00:00Z", null)).toBe(false);
  });
});

describe("therapeutic diet consults", () => {
  it("treats anything but a regular diet as therapeutic", () => {
    expect(isTherapeuticDiet("Low sodium")).toBe(true);
    expect(isTherapeuticDiet("Pureed")).toBe(true);
    expect(isTherapeuticDiet("Regular")).toBe(false);
    expect(isTherapeuticDiet("none")).toBe(false);
    expect(isTherapeuticDiet(undefined)).toBe(false);
  });
  it("is due 3 months after the last consult", () => {
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    expect(consultStatus(null, "2026-10-25").status).toBe("never");
    expect(consultStatus("2026-09-01", "2026-10-25")).toEqual({ status: "current", dueDate: "2026-12-01" });
    expect(consultStatus("2026-07-30", "2026-10-25").status).toBe("due_soon");
    expect(consultStatus("2026-07-01", "2026-10-25").status).toBe("overdue");
  });
});

describe("building logs", () => {
  it("keeps hot water between 105 and 120 °F", () => {
    expect(waterInRange(105)).toBe(true);
    expect(waterInRange(120)).toBe(true);
    expect(waterInRange(121)).toBe(false);
    expect(waterInRange(104.9)).toBe(false);
  });
  it("tracks each shift per quarter", () => {
    const drills = [
      { drillType: "fire", drillDate: "2026-07-10", shift: "day" },
      { drillType: "fire", drillDate: "2026-09-30", shift: "night" },
      { drillType: "disaster", drillDate: "2026-08-01", shift: "all" },
      { drillType: "fire", drillDate: "2026-10-01", shift: "evening" },
    ];
    expect(quarterOf("2026-09-30")).toBe(3);
    expect([...drilledShifts(drills, 2026, 3)].sort()).toEqual(["day", "night"]);
    expect(missingShifts(drills, 2026, 3)).toEqual(["evening"]);
    expect(previousQuarter("2026-10-25")).toEqual({ year: 2026, quarter: 3 });
    expect(previousQuarter("2026-02-01")).toEqual({ year: 2025, quarter: 4 });
  });
  it("flags logs that haven't been done recently", () => {
    expect(isLate(null, "2026-10-25", 7)).toBe(true);
    expect(isLate("2026-10-18T15:00:00Z", "2026-10-25", 7)).toBe(false);
    expect(isLate("2026-10-17", "2026-10-25", 7)).toBe(true);
  });
});
