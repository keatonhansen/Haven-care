import { describe, expect, it } from "vitest";
import { addDaysToDate, describeDue, describeWeightFlag, isValidDate, reviewStatus, weightStatus } from "./clinicalReviewLogic.ts";

const NOW = new Date("2026-10-25T12:00:00Z").getTime();
const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

describe("weightStatus", () => {
  it("flags 5% loss within 30 days", () => {
    const s = weightStatus([{ recordedAt: day(28), weight: 150 }, { recordedAt: day(0), weight: 142 }], NOW);
    expect(s.flags.map((f) => f.days)).toContain(30);
    expect(s.flags[0].pct).toBe(-5.3);
    expect(describeWeightFlag(s.flags[0], 142)).toBe("Lost 5.3% in 30 days (150 → 142 lb)");
  });

  it("does not flag a small loss", () => {
    const s = weightStatus([{ recordedAt: day(30), weight: 150 }, { recordedAt: day(0), weight: 146 }], NOW);
    expect(s.flags).toEqual([]);
    expect(s.changes[0].pct).toBe(-2.7);
  });

  it("flags 10% over 180 days even when each month is gradual", () => {
    const readings = [0, 30, 60, 90, 120, 150, 180].map((d, i) => ({ recordedAt: day(d), weight: 150 - (6 - i) * 0 - (180 - d) / 12 }));
    // 150 at 180 days ago down to 135 today: 10% total, about 1.7% per month
    const s = weightStatus(readings, NOW);
    expect(s.flags.map((f) => f.days)).toEqual([180]);
  });

  it("ignores weight gain and needs a baseline", () => {
    expect(weightStatus([{ recordedAt: day(20), weight: 140 }, { recordedAt: day(0), weight: 150 }], NOW).flags).toEqual([]);
    const single = weightStatus([{ recordedAt: day(3), weight: 140 }], NOW);
    expect(single.changes).toEqual([]);
    expect(single.weighDue).toBe(false);
  });

  it("marks the monthly weight due after 30 days or with no weights", () => {
    expect(weightStatus([{ recordedAt: day(31), weight: 140 }], NOW).weighDue).toBe(true);
    expect(weightStatus([], NOW)).toMatchObject({ latest: null, weighDue: true });
  });

  it("uses the newest reading as current regardless of input order", () => {
    const s = weightStatus([{ recordedAt: day(0), weight: 130 }, { recordedAt: day(25), weight: 140 }], NOW);
    expect(s.latest?.weight).toBe(130);
    expect(s.flags.length).toBe(1);
  });
});

describe("review due dates", () => {
  it("classifies overdue, due soon and on track", () => {
    expect(reviewStatus("2026-10-24", "2026-10-25")).toBe("overdue");
    expect(reviewStatus("2026-10-25", "2026-10-25")).toBe("due_soon");
    expect(reviewStatus("2026-11-08", "2026-10-25")).toBe("due_soon");
    expect(reviewStatus("2026-11-09", "2026-10-25")).toBe("ok");
  });

  it("describes due dates in plain words", () => {
    expect(describeDue("2026-10-22", "2026-10-25")).toBe("Overdue by 3 days");
    expect(describeDue("2026-10-24", "2026-10-25")).toBe("Overdue by 1 day");
    expect(describeDue("2026-10-25", "2026-10-25")).toBe("Due today");
    expect(describeDue("2026-10-30", "2026-10-25")).toBe("Due in 5 days");
  });

  it("adds days across month and year boundaries", () => {
    expect(addDaysToDate("2026-12-20", 180)).toBe("2027-06-18");
    expect(addDaysToDate("2026-01-31", 30)).toBe("2026-03-02");
  });

  it("validates calendar dates", () => {
    expect(isValidDate("2026-10-25")).toBe(true);
    expect(isValidDate("10/25/2026")).toBe(false);
  });
});
