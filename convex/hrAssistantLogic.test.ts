import { describe, expect, it } from "vitest";
import { friendlyHrError, hrCappedNote, shouldStartWeeklyHrBriefing } from "./hrAssistantLogic";

describe("shouldStartWeeklyHrBriefing", () => {
  it("starts only when on and nothing is running", () => {
    expect(shouldStartWeeklyHrBriefing({ enabled: true, runInProgress: false })).toBe(true);
    expect(shouldStartWeeklyHrBriefing({ enabled: true, runInProgress: true })).toBe(false);
    expect(shouldStartWeeklyHrBriefing({ enabled: false, runInProgress: false })).toBe(false);
  });
});

describe("friendlyHrError", () => {
  it("never shows a raw code and falls back for unknown codes", () => {
    expect(friendlyHrError("out_of_credits")).toMatch(/credits/);
    expect(friendlyHrError("agent_unavailable")).toBe("The HR assistant is not available right now.");
    expect(friendlyHrError("sign_in_required")).toMatch(/Sign in/);
    expect(friendlyHrError("something_new")).toBe("The HR briefing didn't finish. Run it again.");
    expect(friendlyHrError(null)).toBe("The HR briefing didn't finish. Run it again.");
  });
});

describe("hrCappedNote", () => {
  it("explains a length cap separately", () => {
    expect(hrCappedNote("output")).toMatch(/length/);
    expect(hrCappedNote("time")).toMatch(/stopped early/);
  });
});
