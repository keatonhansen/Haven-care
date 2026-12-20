import { describe, expect, it } from "vitest";
import {
  diffProfile, guessTimeWindows, isPrnOrder, mapRoute, medEntryProblem, normalizeDate, normalizeDirective, normalizeExtraction,
  validateApply, vitalRecordedAt,
} from "./chartImportLogic.ts";

describe("medications from documents", () => {
  it("maps written routes to the eMAR's routes", () => {
    expect(mapRoute("PO")).toBe("oral");
    expect(mapRoute("by mouth")).toBe("oral");
    expect(mapRoute("subQ")).toBe("injection");
    expect(mapRoute("nebulizer")).toBe("inhaled");
    expect(mapRoute("transdermal patch")).toBe("topical");
    expect(mapRoute("rectal")).toBe("other");
  });
  it("guesses med pass times from the frequency", () => {
    expect(guessTimeWindows("BID")).toEqual(["morning", "evening"]);
    expect(guessTimeWindows("three times daily")).toEqual(["morning", "noon", "evening"]);
    expect(guessTimeWindows("QHS")).toEqual(["bedtime"]);
    expect(guessTimeWindows("daily")).toEqual(["morning"]);
  });
  it("spots as-needed orders", () => {
    expect(isPrnOrder("q4h PRN pain")).toBe(true);
    expect(isPrnOrder("daily", "as needed for anxiety")).toBe(true);
    expect(isPrnOrder("daily")).toBe(false);
  });
  it("requires a dose, frequency and times for scheduled meds", () => {
    const base = { name: "Lasix", dose: "20 mg", route: "oral" as const, frequency: "daily", type: "scheduled" as const, timeWindows: ["morning"] };
    expect(medEntryProblem(base)).toBeNull();
    expect(medEntryProblem({ ...base, dose: " " })).toMatch(/dose/);
    expect(medEntryProblem({ ...base, timeWindows: [] })).toMatch(/med pass time/);
    expect(medEntryProblem({ ...base, type: "prn", timeWindows: [] })).toBeNull();
  });
  it("dates document vitals at midday", () => {
    expect(vitalRecordedAt("9/30/2026", "2026-10-25")).toBe("2026-09-30T18:00:00.000Z");
    expect(vitalRecordedAt(undefined, "2026-10-25")).toBe("2026-10-25T18:00:00.000Z");
  });
});

describe("normalizeDate", () => {
  it("accepts ISO and US formats", () => {
    expect(normalizeDate("1938-04-09")).toBe("1938-04-09");
    expect(normalizeDate("4/9/1938")).toBe("1938-04-09");
    expect(normalizeDate("04-09-38")).toBe("1938-04-09");
    expect(normalizeDate("10/1/26")).toBe("2026-10-01");
  });
  it("rejects impossible or empty dates", () => {
    expect(normalizeDate("2/30/1940")).toBeUndefined();
    expect(normalizeDate("unknown")).toBeUndefined();
    expect(normalizeDate("April 1938")).toBeUndefined();
  });
});

describe("normalizeDirective", () => {
  it("maps free text to chart choices", () => {
    expect(normalizeDirective("DNR/DNI")).toBe("dnr_dni");
    expect(normalizeDirective("Do Not Resuscitate")).toBe("dnr");
    expect(normalizeDirective("POLST: comfort measures only")).toBe("comfort_care");
    expect(normalizeDirective("Full Code")).toBe("full_code");
    expect(normalizeDirective("full_code")).toBe("full_code");
    expect(normalizeDirective("see attached")).toBeUndefined();
  });
});

describe("normalizeExtraction", () => {
  it("drops empty values, unknown fields and impossible vitals", () => {
    const out = normalizeExtraction({
      documentDate: "10/20/2026",
      profile: { allergies: "NKDA", medicareNumber: " 1EG4-TE5-MK73 ", phone: "N/A", poaEmail: "not an email", madeUp: "x" },
      medications: [{ name: "Metoprolol", dose: "25 mg" }, { name: "" }],
      hasPhysicianSignature: "yes",
      vitals: [{ date: "2026-10-20", weight: 142, pulse: 900 }, { pulse: "abc" }],
    });
    expect(out.documentDate).toBe("2026-10-20");
    expect(out.profile).toEqual({ allergies: "NKDA", medicareNumber: "1EG4-TE5-MK73" });
    expect(out.medications).toHaveLength(1);
    expect(out.hasPhysicianSignature).toBe(false); // only a literal true counts
    expect(out.vitals).toEqual([{ date: "2026-10-20", weight: 142, systolic: undefined, diastolic: undefined, pulse: undefined, oxygenSat: undefined, glucose: undefined, temperature: undefined }]);
  });
  it("survives garbage", () => {
    expect(normalizeExtraction(null)).toMatchObject({ profile: {}, medications: [], vitals: [], hasPhysicianSignature: false });
  });
});

describe("diffProfile", () => {
  it("labels new, different and matching values", () => {
    const rows = diffProfile(
      { phone: "435-555-1234", allergies: "Penicillin", diagnoses: "" },
      { phone: "(435) 555-1234", allergies: "Sulfa", diagnoses: "CHF, COPD" },
    );
    expect(rows.map((r) => [r.key, r.status])).toEqual([["phone", "same"], ["diagnoses", "new"], ["allergies", "different"]]);
  });
});

describe("validateApply", () => {
  it("cleans valid values and rejects bad ones", () => {
    expect(validateApply({ advanceDirective: "DNR", dateOfBirth: "4/9/1938" })).toEqual({ advanceDirective: "dnr", dateOfBirth: "1938-04-09" });
    expect(() => validateApply({ dateOfBirth: "someday" })).toThrow(/Date of birth/);
    expect(() => validateApply({ role: "admin" })).toThrow(/Unknown field/);
  });
});
