import { describe, expect, it } from "vitest";
import { friendlyRegulationError, regulationCappedNote, shouldStartWeeklyCheck } from "./regulationWatchLogic";

describe("shouldStartWeeklyCheck", () => {
  it("starts only when on and nothing is running", () => {
    expect(shouldStartWeeklyCheck({ enabled: true, runInProgress: false })).toBe(true);
    expect(shouldStartWeeklyCheck({ enabled: true, runInProgress: true })).toBe(false);
    expect(shouldStartWeeklyCheck({ enabled: false, runInProgress: false })).toBe(false);
  });
});

describe("friendlyRegulationError", () => {
  it("never shows a raw code and falls back for unknown codes", () => {
    expect(friendlyRegulationError("out_of_credits")).toMatch(/credits/);
    expect(friendlyRegulationError("agent_unavailable")).toBe("The regulation assistant is not available right now.");
    expect(friendlyRegulationError("sign_in_required")).toMatch(/Sign in/);
    expect(friendlyRegulationError("something_new")).toBe("The regulation check didn't finish. Run it again.");
    expect(friendlyRegulationError(null)).toBe("The regulation check didn't finish. Run it again.");
  });
});

describe("regulationCappedNote", () => {
  it("explains a length cap separately", () => {
    expect(regulationCappedNote("output")).toMatch(/length/);
    expect(regulationCappedNote("time")).toMatch(/stopped early/);
  });
});
