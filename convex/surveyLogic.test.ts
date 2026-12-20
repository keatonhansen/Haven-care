import { describe, expect, it } from "vitest";
import { classifyDoseOutcome, diffFields, dueAtUtc, reportDays } from "./surveyLogic";

// Mountain time in winter: UTC-7, getTimezoneOffset() = 420
const MT = 420;

describe("classifyDoseOutcome", () => {
  const morning = { date: "2026-10-01", timeWindow: "morning" };
  const due = dueAtUtc("2026-10-01", "morning", MT) ?? 0;

  it("uses the facility's local pass time", () => {
    expect(new Date(due).toISOString()).toBe("2026-10-01T15:00:00.000Z");
  });

  it("counts doses charted within an hour as on time and later ones as late", () => {
    const at = (min: number) => new Date(due + min * 60_000).toISOString();
    expect(classifyDoseOutcome({ ...morning, status: "given", administeredAt: at(59) }, MT, due)).toBe("on_time");
    expect(classifyDoseOutcome({ ...morning, status: "given", administeredAt: at(61) }, MT, due)).toBe("late");
  });

  it("marks uncharted doses missed only after the grace period", () => {
    const blank = { ...morning, status: null, administeredAt: null };
    expect(classifyDoseOutcome(blank, MT, due + 30 * 60_000)).toBe("pending");
    expect(classifyDoseOutcome(blank, MT, due + 61 * 60_000)).toBe("missed");
  });

  it("keeps refused and held as their own outcomes", () => {
    expect(classifyDoseOutcome({ ...morning, status: "refused", administeredAt: null }, MT, due)).toBe("refused");
    expect(classifyDoseOutcome({ ...morning, status: "held", administeredAt: null }, MT, due)).toBe("held");
  });
});

describe("reportDays", () => {
  it("lists every day inclusive and rejects bad or oversized ranges", () => {
    expect(reportDays("2026-10-30", "2026-11-01")).toEqual(["2026-10-30", "2026-10-31", "2026-11-01"]);
    expect(reportDays("2026-10-05", "2026-10-01")).toBeNull();
    expect(reportDays("2026-01-01", "2026-12-31")).toBeNull();
    expect(reportDays("10/01/2026", "2026-10-02")).toBeNull();
  });
});

describe("diffFields", () => {
  it("returns only changed fields, ignoring system and unset fields", () => {
    const diff = diffFields({ _id: "x", dose: "5 mg", name: "Oxy", note: "a" }, { dose: "10 mg", name: "Oxy", note: undefined });
    expect(diff).toEqual({ before: { dose: "5 mg" }, after: { dose: "10 mg" } });
    expect(diffFields({ dose: "5 mg" }, { dose: "5 mg" })).toBeNull();
  });
});
