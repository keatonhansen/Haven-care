import { describe, expect, it } from "vitest";
import { cappedNote, friendlyResearchError, shouldStartScheduledRun } from "./improvementResearchLogic";

describe("shouldStartScheduledRun", () => {
  it("starts only when on and nothing is running", () => {
    expect(shouldStartScheduledRun({ enabled: true, runInProgress: false })).toBe(true);
    expect(shouldStartScheduledRun({ enabled: true, runInProgress: true })).toBe(false);
    expect(shouldStartScheduledRun({ enabled: false, runInProgress: false })).toBe(false);
  });
});

describe("friendlyResearchError", () => {
  it("never shows a raw code and falls back for unknown codes", () => {
    expect(friendlyResearchError("out_of_credits")).toMatch(/credits/);
    expect(friendlyResearchError("agent_unavailable")).toBe("The research assistant is not available right now.");
    expect(friendlyResearchError("something_new")).toBe("The research didn't finish. Run it again.");
    expect(friendlyResearchError(null)).toBe("The research didn't finish. Run it again.");
  });
});

describe("cappedNote", () => {
  it("explains a length cap separately", () => {
    expect(cappedNote("output")).toMatch(/length/);
    expect(cappedNote("time")).toMatch(/stopped early/);
  });
});
