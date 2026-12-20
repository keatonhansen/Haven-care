import { describe, expect, it } from "vitest";
import { friendlySurveyorError, shouldStartWeeklyResearch, surveyorCappedNote } from "./surveyorResearchLogic";

describe("shouldStartWeeklyResearch", () => {
  it("starts only when on and nothing is running", () => {
    expect(shouldStartWeeklyResearch({ enabled: true, runInProgress: false })).toBe(true);
    expect(shouldStartWeeklyResearch({ enabled: true, runInProgress: true })).toBe(false);
    expect(shouldStartWeeklyResearch({ enabled: false, runInProgress: false })).toBe(false);
  });
});

describe("friendlySurveyorError", () => {
  it("never shows a raw code and falls back for unknown codes", () => {
    expect(friendlySurveyorError("out_of_credits")).toMatch(/credits/);
    expect(friendlySurveyorError("agent_unavailable")).toBe("The surveyor research assistant is not available right now.");
    expect(friendlySurveyorError("sign_in_required")).toMatch(/Sign in/);
    expect(friendlySurveyorError("something_new")).toBe("The surveyor research didn't finish. Run it again.");
    expect(friendlySurveyorError(null)).toBe("The surveyor research didn't finish. Run it again.");
  });
});

describe("surveyorCappedNote", () => {
  it("explains a length cap separately", () => {
    expect(surveyorCappedNote("output")).toMatch(/length/);
    expect(surveyorCappedNote("time")).toMatch(/stopped early/);
  });
});
