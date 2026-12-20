import { describe, expect, it } from "vitest";
import { addDays, detectOutbreaks, monthRange, monthlySummary, validateCase, validateResolve } from "./infectionControlLogic";

const TODAY = "2026-11-10";
const base = { personName: "Ana", onsetDate: "2026-11-08", symptoms: "Fever", isolation: false };

describe("infection control logic", () => {
  it("does calendar math across month and year ends", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(monthRange("2026-12")).toEqual({ start: "2026-12-01", endExclusive: "2027-01-01" });
  });

  it("warns when a type crosses its threshold inside the 7-day window only", () => {
    const flu = (onsetDate: string) => ({ infectionType: "influenza" as const, onsetDate, personType: "resident" as const });
    const uti = (onsetDate: string) => ({ infectionType: "uti" as const, onsetDate, personType: "resident" as const });
    // Flu: 2 in window → warn. UTI: 2 in window + 1 just outside → no warning
    const cases = [flu("2026-11-04"), flu("2026-11-10"), uti("2026-11-09"), uti("2026-11-08"), uti("2026-11-03"), flu("2026-11-11")];
    const warnings = detectOutbreaks(cases, TODAY);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ infectionType: "influenza", count: 2, firstOnset: "2026-11-04", lastOnset: "2026-11-10" });
  });

  it("summarizes a month with a resident rate per 100", () => {
    const s = monthlySummary([
      { infectionType: "uti", onsetDate: "2026-11-01", personType: "resident", antibiotic: "Keflex", isolation: false, status: "resolved" },
      { infectionType: "uti", onsetDate: "2026-11-02", personType: "resident", antibiotic: " ", isolation: true, status: "active", hospitalized: true },
      { infectionType: "covid", onsetDate: "2026-11-03", personType: "staff", isolation: true, status: "active" },
    ], 40);
    expect(s).toMatchObject({ total: 3, residents: 2, staff: 1, onAntibiotics: 1, isolated: 2, hospitalized: 1, stillActive: 2, ratePer100: 5 });
    expect(s.byType).toEqual([{ infectionType: "uti", residents: 2, staff: 0 }, { infectionType: "covid", residents: 0, staff: 1 }]);
    expect(monthlySummary([], 0).ratePer100).toBeNull();
  });

  it("validates case entries", () => {
    expect(validateCase(base, TODAY)).toBeNull();
    expect(validateCase({ ...base, personName: " " }, TODAY)).toMatch(/who is sick/);
    expect(validateCase({ ...base, onsetDate: "2026-11-11" }, TODAY)).toMatch(/future/);
    expect(validateCase({ ...base, isolation: true }, TODAY)).toMatch(/type of isolation/);
    expect(validateCase({ ...base, antibioticStart: "2026-11-08" }, TODAY)).toMatch(/Name the antibiotic/);
    expect(validateCase({ ...base, antibiotic: "Keflex", antibioticStart: "2026-11-09", antibioticEnd: "2026-11-08" }, TODAY)).toMatch(/before the start/);
  });

  it("validates resolve dates", () => {
    expect(validateResolve("2026-11-05", "2026-11-04", TODAY)).toMatch(/before the onset/);
    expect(validateResolve("2026-11-05", "2026-11-11", TODAY)).toMatch(/future/);
    expect(validateResolve("2026-11-05", "2026-11-10", TODAY)).toBeNull();
  });
});
