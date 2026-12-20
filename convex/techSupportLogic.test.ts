import { describe, expect, it } from "vitest";
import { buildDigestPrompt, buildSupportPrompt, extractReply, friendlyTechSupportError, ISSUE_MAX_LENGTH, openRouterErrorCode, shouldStartDigest, validateIssue } from "./techSupportLogic";

describe("shouldStartDigest", () => {
  it("runs only with new issues and no review in progress", () => {
    expect(shouldStartDigest({ issueCount: 3, digestInProgress: false })).toBe(true);
    expect(shouldStartDigest({ issueCount: 0, digestInProgress: false })).toBe(false);
    expect(shouldStartDigest({ issueCount: 3, digestInProgress: true })).toBe(false);
  });
});

describe("buildDigestPrompt", () => {
  it("numbers each issue and trims very long ones", () => {
    const prompt = buildDigestPrompt(["Printer offline", "y".repeat(1000)]);
    expect(prompt).toContain("1. Printer offline");
    expect(prompt).toContain(`2. ${"y".repeat(600)}`);
    expect(prompt).not.toContain("y".repeat(601));
  });
});

describe("validateIssue", () => {
  it("trims and accepts a real description", () => {
    expect(validateIssue("  The eMAR page won't load on my tablet  ")).toEqual({
      ok: true, issue: "The eMAR page won't load on my tablet",
    });
  });
  it("rejects blank, too short and too long text", () => {
    expect(validateIssue("   ").ok).toBe(false);
    expect(validateIssue("help").ok).toBe(false);
    expect(validateIssue("x".repeat(ISSUE_MAX_LENGTH + 1)).ok).toBe(false);
  });
});

describe("buildSupportPrompt", () => {
  it("includes the issue and the time zone when given", () => {
    const prompt = buildSupportPrompt("Printer is offline", "America/Chicago");
    expect(prompt).toContain("Printer is offline");
    expect(prompt).toContain("America/Chicago");
    expect(buildSupportPrompt("Printer is offline", undefined)).not.toContain("time zone is");
  });
});

describe("extractReply", () => {
  it("returns trimmed text and null for empty or malformed replies", () => {
    expect(extractReply({ choices: [{ message: { content: "  Restart the printer.  " } }] })).toBe("Restart the printer.");
    expect(extractReply({ choices: [{ message: { content: "   " } }] })).toBeNull();
    expect(extractReply({ choices: [] })).toBeNull();
    expect(extractReply(null)).toBeNull();
  });
});

describe("openRouterErrorCode", () => {
  it("maps the free daily limit and access problems to friendly codes", () => {
    expect(friendlyTechSupportError(openRouterErrorCode(429))).toMatch(/free limit/);
    expect(friendlyTechSupportError(openRouterErrorCode(402))).toMatch(/not available/);
    expect(openRouterErrorCode(500)).toBe("run_failed");
  });
});

describe("friendlyTechSupportError", () => {
  it("never shows a raw code and falls back for unknown codes", () => {
    expect(friendlyTechSupportError("end_user_rate_limited")).toMatch(/a lot of requests/);
    expect(friendlyTechSupportError("agent_unavailable")).toMatch(/not available/);
    expect(friendlyTechSupportError("something_new")).toBe("Tech Support couldn't finish this one. Submit it again.");
    expect(friendlyTechSupportError(null)).toBe("Tech Support couldn't finish this one. Submit it again.");
  });
});
