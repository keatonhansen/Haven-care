import { describe, expect, it } from "vitest";
import { classifyDose, currentShift, isFollowUpDue, rateTone, summarizeDoses } from "./med-safety.ts";

const at = (h: number, m = 0) => new Date(2026, 9, 22, h, m);
const given = (h: number, m = 0) => at(h, m).toISOString();

describe("classifyDose", () => {
  const morning = { date: "2026-10-22", timeWindow: "morning" };

  it("marks a dose given within the grace hour as on time, and after it as late", () => {
    expect(classifyDose({ ...morning, status: "given", administeredAt: given(8, 59) }, at(12))).toBe("on_time");
    expect(classifyDose({ ...morning, status: "given", administeredAt: given(9, 30) }, at(12))).toBe("late");
  });

  it("only calls an undocumented dose missed once the grace hour has passed", () => {
    expect(classifyDose({ ...morning, status: null, administeredAt: null }, at(7))).toBe("upcoming");
    expect(classifyDose({ ...morning, status: null, administeredAt: null }, at(8, 30))).toBe("due");
    expect(classifyDose({ ...morning, status: null, administeredAt: null }, at(9, 1))).toBe("missed");
  });

  it("keeps documented refusals and holds separate from missed doses", () => {
    expect(classifyDose({ ...morning, status: "refused", administeredAt: null }, at(20))).toBe("refused");
    expect(classifyDose({ ...morning, status: "held", administeredAt: null }, at(20))).toBe("held");
  });
});

describe("summarizeDoses", () => {
  it("computes the on-time rate from doses with a known outcome only", () => {
    const totals = summarizeDoses(["on_time", "on_time", "on_time", "late", "upcoming", "refused"]);
    expect(totals.rate).toBe(75);
    expect(totals.total).toBe(6);
    expect(summarizeDoses(["upcoming"]).rate).toBeNull();
  });

  it("bands rates into colors", () => {
    expect(rateTone(96)).toBe("good");
    expect(rateTone(90)).toBe("warn");
    expect(rateTone(70)).toBe("bad");
    expect(rateTone(null)).toBe("none");
  });
});

describe("PRN and shift helpers", () => {
  it("waits an hour before asking for a PRN follow-up", () => {
    expect(isFollowUpDue(given(10), at(10, 30))).toBe(false);
    expect(isFollowUpDue(given(10), at(11))).toBe(true);
  });

  it("maps hours to shifts", () => {
    expect(currentShift(at(7))).toBe("day");
    expect(currentShift(at(15))).toBe("evening");
    expect(currentShift(at(23))).toBe("night");
    expect(currentShift(at(3))).toBe("night");
  });
});
