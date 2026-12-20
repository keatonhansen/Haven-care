import { describe, expect, it } from "vitest";
import {
  canUseDieteticsAdvisor, dieteticsCappedNote, friendlyDieteticsError, shouldStartWeeklyDietetics,
} from "./dieteticsAdvisorLogic";

describe("canUseDieteticsAdvisor", () => {
  it("allows leaders, dining and clinical staff only", () => {
    expect(canUseDieteticsAdvisor("dining")).toBe(true);
    expect(canUseDieteticsAdvisor("admin")).toBe(true);
    expect(canUseDieteticsAdvisor("nursing")).toBe(true);
    expect(canUseDieteticsAdvisor("sales")).toBe(false);
    expect(canUseDieteticsAdvisor(undefined)).toBe(false);
  });
});

describe("shouldStartWeeklyDietetics", () => {
  it("starts only when on and nothing is running", () => {
    expect(shouldStartWeeklyDietetics({ enabled: true, runInProgress: false })).toBe(true);
    expect(shouldStartWeeklyDietetics({ enabled: true, runInProgress: true })).toBe(false);
    expect(shouldStartWeeklyDietetics({ enabled: false, runInProgress: false })).toBe(false);
  });
});

describe("friendlyDieteticsError", () => {
  it("never shows a raw code and falls back for unknown codes", () => {
    expect(friendlyDieteticsError("out_of_credits")).toMatch(/credits/);
    expect(friendlyDieteticsError("agent_unavailable")).toBe("The dietary advisor is not available right now.");
    expect(friendlyDieteticsError("sign_in_required")).toMatch(/Sign in/);
    expect(friendlyDieteticsError("something_new")).toBe("The dietary review didn't finish. Run it again.");
    expect(friendlyDieteticsError(null)).toBe("The dietary review didn't finish. Run it again.");
  });
});

describe("dieteticsCappedNote", () => {
  it("explains a length cap separately", () => {
    expect(dieteticsCappedNote("output")).toMatch(/length/);
    expect(dieteticsCappedNote("time")).toMatch(/stopped early/);
  });
});
