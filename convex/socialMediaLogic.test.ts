import { describe, expect, it } from "vitest";
import {
  canMoveReview, canUseSocialMedia, friendlySocialError, shouldStartDailySocialPost, socialCappedNote, socialDailyPrompt,
} from "./socialMediaLogic";

describe("canUseSocialMedia", () => {
  it("allows leaders and marketing only", () => {
    expect(canUseSocialMedia("admin")).toBe(true);
    expect(canUseSocialMedia("marketing")).toBe(true);
    expect(canUseSocialMedia("nursing")).toBe(false);
    expect(canUseSocialMedia(undefined)).toBe(false);
  });
});

describe("shouldStartDailySocialPost", () => {
  it("starts only when on and nothing is running", () => {
    expect(shouldStartDailySocialPost({ enabled: true, runInProgress: false })).toBe(true);
    expect(shouldStartDailySocialPost({ enabled: true, runInProgress: true })).toBe(false);
    expect(shouldStartDailySocialPost({ enabled: false, runInProgress: false })).toBe(false);
  });
});

describe("friendlySocialError", () => {
  it("never shows a raw code and falls back for unknown codes", () => {
    expect(friendlySocialError("out_of_credits")).toMatch(/credits/);
    expect(friendlySocialError("agent_unavailable")).toBe("The social media assistant is not available right now.");
    expect(friendlySocialError("sign_in_required")).toMatch(/Sign in/);
    expect(friendlySocialError("something_new")).toBe("The content plan didn't finish. Run it again.");
    expect(friendlySocialError(null)).toBe("The content plan didn't finish. Run it again.");
  });
});

describe("socialCappedNote", () => {
  it("explains a length cap separately", () => {
    expect(socialCappedNote("output")).toMatch(/length/);
    expect(socialCappedNote("time")).toMatch(/stopped early/);
  });
});

describe("canMoveReview", () => {
  it("only lets approved posts be marked posted", () => {
    expect(canMoveReview("needs_review", "approved")).toBe(true);
    expect(canMoveReview("needs_review", "posted")).toBe(false);
    expect(canMoveReview("changes_requested", "posted")).toBe(false);
    expect(canMoveReview("approved", "posted")).toBe(true);
    expect(canMoveReview("posted", "approved")).toBe(true);
    expect(canMoveReview("posted", "needs_review")).toBe(false);
  });
});

describe("socialDailyPrompt", () => {
  it("names the day and keeps the privacy rule", () => {
    const prompt = socialDailyPrompt("Monday, December 21, 2026");
    expect(prompt).toContain("Monday, December 21, 2026");
    expect(prompt).toMatch(/Never include resident names/);
  });
});
