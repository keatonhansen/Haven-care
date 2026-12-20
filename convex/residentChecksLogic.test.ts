import { describe, expect, it } from "vitest";
import {
  buildResidentCheckPrompt, friendlyResidentCheckError, residentCheckCappedNote, rosterCsv, shouldStartDailyCheck,
  type RosterRow,
} from "./residentChecksLogic";

const row: RosterRow = {
  name: 'Mary "May" Smith, Jr', community: "St. George", unit: "12", status: "active",
  moveInDate: "2026-01-02", moveOutDate: "", phone: "555-0100", email: "may@example.com",
};

describe("shouldStartDailyCheck", () => {
  it("starts only when on, idle, and there are residents", () => {
    expect(shouldStartDailyCheck({ enabled: true, runInProgress: false, residentCount: 4 })).toBe(true);
    expect(shouldStartDailyCheck({ enabled: true, runInProgress: true, residentCount: 4 })).toBe(false);
    expect(shouldStartDailyCheck({ enabled: false, runInProgress: false, residentCount: 4 })).toBe(false);
    expect(shouldStartDailyCheck({ enabled: true, runInProgress: false, residentCount: 0 })).toBe(false);
  });
});

describe("rosterCsv", () => {
  it("quotes commas and quotes, and flattens line breaks", () => {
    const csv = rosterCsv([{ ...row, unit: "12\nB" }]);
    const [header, line] = csv.split("\n");
    expect(header).toBe("name,community,unit,status,moveInDate,moveOutDate,phone,email");
    expect(line).toBe('"Mary ""May"" Smith, Jr",St. George,12 B,active,2026-01-02,,555-0100,may@example.com');
  });
});

describe("buildResidentCheckPrompt", () => {
  it("includes the date and the roster", () => {
    const prompt = buildResidentCheckPrompt([row], "2026-12-19");
    expect(prompt).toContain("Today is 2026-12-19");
    expect(prompt).toContain("St. George,12,active");
  });
});

describe("friendlyResidentCheckError", () => {
  it("never shows a raw code and falls back for unknown codes", () => {
    expect(friendlyResidentCheckError("out_of_credits")).toMatch(/credits/);
    expect(friendlyResidentCheckError("agent_unavailable")).toBe("The Resident Checker is not available right now.");
    expect(friendlyResidentCheckError("sign_in_required")).toMatch(/Sign in/);
    expect(friendlyResidentCheckError("something_new")).toBe("The resident check didn't finish. Run it again.");
    expect(friendlyResidentCheckError(null)).toBe("The resident check didn't finish. Run it again.");
  });
});

describe("residentCheckCappedNote", () => {
  it("explains a length cap separately", () => {
    expect(residentCheckCappedNote("output")).toMatch(/length/);
    expect(residentCheckCappedNote("time")).toMatch(/stopped early/);
  });
});
