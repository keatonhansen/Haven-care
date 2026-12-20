import { describe, expect, it } from "vitest";
import { findGaps, isCnaShift, rulesFor, weekCoverage, type CoverageShift } from "./coverageLogic.ts";
import { retentionUntil } from "./staffSeparationLogic.ts";

const shift = (over: Partial<CoverageShift>): CoverageShift => ({
  date: "2026-10-26", startTime: "07:00", endTime: "15:00", isCna: true, hasCpr: true, secureUnit: false, ...over,
});
const all = () => true;

describe("findGaps", () => {
  it("finds no gap when three shifts cover the day", () => {
    const day = [shift({}), shift({ startTime: "15:00", endTime: "23:00" }), shift({ startTime: "23:00", endTime: "07:00" })];
    // Overnight from the previous night covers midnight to 7am
    const prior = shift({ date: "2026-10-25", startTime: "23:00", endTime: "07:00" });
    expect(findGaps([...day, prior], "2026-10-26", all)).toEqual([]);
  });
  it("reports the uncovered hours", () => {
    expect(findGaps([shift({})], "2026-10-26", all)).toEqual([
      { start: "00:00", end: "07:00" },
      { start: "15:00", end: "24:00" },
    ]);
  });
  it("treats an empty day as a full-day gap", () => {
    expect(findGaps([], "2026-10-26", all)).toEqual([{ start: "00:00", end: "24:00" }]);
  });
  it("only counts qualifying staff", () => {
    const gaps = findGaps([shift({ startTime: "00:00", endTime: "00:00", hasCpr: false })], "2026-10-26", (s) => s.hasCpr);
    expect(gaps).toHaveLength(1);
  });
});

describe("rules", () => {
  it("defaults to Type II and adds memory care when there's a secure unit", () => {
    expect(rulesFor({})).toEqual(["cna", "cpr"]);
    expect(rulesFor({ facilityType: "type_i", hasSecureUnit: true })).toEqual(["cpr", "secure"]);
  });
  it("skips checks that don't apply", () => {
    const [day] = weekCoverage(["2026-10-26"], [], { facilityType: "type_i" });
    expect(day.gaps.cna).toEqual([]);
    expect(day.gaps.secure).toEqual([]);
    expect(day.gaps.cpr).toHaveLength(1);
  });
  it("recognizes CNA shifts by role or shift label", () => {
    expect(isCnaShift("cna", undefined)).toBe(true);
    expect(isCnaShift("med_tech", "CNA float")).toBe(true);
    expect(isCnaShift("med_tech", "Med pass")).toBe(false);
  });
});

describe("retentionUntil", () => {
  it("keeps personnel files four years", () => {
    expect(retentionUntil("2026-10-25")).toBe("2030-10-25");
    expect(retentionUntil("2028-02-29")).toBe("2032-02-29");
  });
});
