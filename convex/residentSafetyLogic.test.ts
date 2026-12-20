import { describe, expect, it } from "vitest";
import { buildSafetySummary, latestFallRisk, summarizeMobility, type SafetyInput } from "./residentSafetyLogic.ts";

const seeAll: SafetyInput = { canSeeCareInfo: true, canSeeCodeStatus: true, canSeeFallRisk: true, canSeeEvacuation: true };

describe("buildSafetySummary: missing values", () => {
  it("marks every field missing on a blank record, never blank", () => {
    const s = buildSafetySummary(seeAll);
    for (const field of [s.codeStatus, s.allergies, s.diet, s.fallRisk, s.mobility, s.evacuation]) {
      expect(field.state).toBe("missing");
    }
  });

  it("treats an 'unknown' code status as not recorded", () => {
    expect(buildSafetySummary({ ...seeAll, advanceDirective: "unknown" }).codeStatus).toEqual({ state: "missing" });
  });

  it("treats placeholders like N/A, TBD and whitespace as not recorded", () => {
    for (const raw of ["N/A", "tbd", "   ", "Pending", "?"]) {
      const s = buildSafetySummary({ ...seeAll, allergies: raw, diet: raw, mobilityAids: raw });
      expect(s.allergies.state, raw).toBe("missing");
      expect(s.diet.state, raw).toBe("missing");
      expect(s.mobility.state, raw).toBe("missing");
    }
  });

  it("keeps NKDA as a recorded value, not missing", () => {
    expect(buildSafetySummary({ ...seeAll, allergies: "NKDA" }).allergies).toEqual({ state: "recorded", value: { kind: "nkda" } });
  });

  it("lists real allergies without the NKDA-style entries", () => {
    const s = buildSafetySummary({ ...seeAll, allergies: "Penicillin, latex" });
    expect(s.allergies).toEqual({ state: "recorded", value: { kind: "allergies", list: ["Penicillin", "latex"] } });
  });

  it("records the code status, diet, fall risk and evacuation help when present", () => {
    const s = buildSafetySummary({
      ...seeAll,
      advanceDirective: "dnr_dni",
      diet: " Pureed ",
      fallRisk: { level: "high", assessedOn: "2026-12-01", score: 55 },
      evacuation: { assistance: "two_assist", needs: ["wheelchair"], source: "profile" },
    });
    expect(s.codeStatus).toEqual({ state: "recorded", value: "dnr_dni" });
    expect(s.diet).toEqual({ state: "recorded", value: "Pureed" });
    expect(s.fallRisk.state).toBe("recorded");
    expect(s.evacuation).toEqual({ state: "recorded", value: { assistance: "two_assist", label: "2-person assist", source: "profile" } });
    // Mobility comes from the roster needs when the profile field is empty
    expect(s.mobility).toEqual({ state: "recorded", value: { label: "Wheelchair", detail: null } });
  });
});

describe("buildSafetySummary: role restrictions", () => {
  it("shows restricted, not missing, for fields the role can't see", () => {
    const s = buildSafetySummary({
      canSeeCareInfo: false, canSeeCodeStatus: false, canSeeFallRisk: false, canSeeEvacuation: false,
      advanceDirective: "dnr", allergies: "Penicillin", diet: "Pureed", mobilityAids: "Walker",
    });
    for (const field of [s.codeStatus, s.allergies, s.diet, s.fallRisk, s.mobility, s.evacuation]) {
      expect(field.state).toBe("restricted");
    }
  });

  it("lets roster viewers see mobility even without care info", () => {
    const s = buildSafetySummary({ canSeeCareInfo: false, canSeeCodeStatus: true, canSeeFallRisk: false, canSeeEvacuation: true, mobilityAids: "Walker" });
    expect(s.mobility).toEqual({ state: "recorded", value: { label: "Walker", detail: "Walker" } });
    expect(s.allergies.state).toBe("restricted");
  });
});

describe("summarizeMobility", () => {
  it("picks the device needing the most help", () => {
    expect(summarizeMobility("Walker, Wheelchair (manual, self-propel), Eyeglasses")?.label).toBe("Wheelchair");
    expect(summarizeMobility("Rollator (4-wheel walker with seat)")?.label).toBe("Walker");
    expect(summarizeMobility("Cane (single-point), Eyeglasses")?.label).toBe("Cane");
    expect(summarizeMobility("Ambulatory")?.label).toBe("Ambulatory");
  });

  it("says no walking aid when only other aids are listed", () => {
    expect(summarizeMobility("Reading glasses only, Hearing aid (left)")).toEqual({ label: "No walking aid listed", detail: "Reading glasses only, Hearing aid (left)" });
  });

  it("returns null when nothing is recorded", () => {
    expect(summarizeMobility(undefined)).toBeNull();
    expect(summarizeMobility("N/A", [])).toBeNull();
  });
});

describe("latestFallRisk", () => {
  const row = (over: Partial<Parameters<typeof latestFallRisk>[0][number]>) => ({
    assessmentType: "fall_risk", status: "completed", _creationTime: 1, ...over,
  });

  it("uses the most recent completed fall-risk assessment", () => {
    const r = latestFallRisk([
      row({ fallRiskLevel: "low", completedDate: "2026-01-01" }),
      row({ fallRiskLevel: "high", completedDate: "2026-11-01", fallRiskScore: 60 }),
      row({ assessmentType: "adl", completedDate: "2026-12-01" }),
      row({ status: "pending", fallRiskLevel: "moderate", completedDate: "2026-12-10" }),
    ]);
    expect(r).toEqual({ level: "high", assessedOn: "2026-11-01", score: 60 });
  });

  it("is null with no completed fall-risk level", () => {
    expect(latestFallRisk([row({ status: "in_progress", fallRiskLevel: "high" }), row({})])).toBeNull();
  });
});
