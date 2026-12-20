import { describe, expect, it } from "vitest";
import { scoreLead, tierFor, reachedStage } from "./leadScore";

const NOW = new Date("2026-10-22T12:00:00Z").getTime();
const TODAY = "2026-10-22";
const daysAgo = (n: number) => NOW - n * 86_400_000;

describe("scoreLead", () => {
  it("scores a fresh inquiry with no activity as cold", () => {
    const r = scoreLead({ stage: "inquiry", activities: [] }, NOW, TODAY);
    expect(r.score).toBe(10);
    expect(r.tier).toBe("cold");
    expect(r.lastTouchAt).toBeNull();
  });

  it("rewards recent touches, recency, strong sources and scheduled follow-ups", () => {
    const r = scoreLead({
      stage: "tour", source: "referral", nextFollowUpDate: "2026-10-25",
      activities: [{ type: "call", at: daysAgo(1) }, { type: "email", at: daysAgo(5) }, { type: "stage_change", at: daysAgo(6) }],
    }, NOW, TODAY);
    // 30 stage + 10 (2 touches) + 15 recency + 10 referral + 5 follow-up
    expect(r.score).toBe(70);
    expect(r.tier).toBe("hot");
  });

  it("caps engagement points and ignores automatic stage changes as touches", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ type: "call", at: daysAgo(i + 1) }));
    const r = scoreLead({ stage: "inquiry", activities: many }, NOW, TODAY);
    expect(r.score).toBe(10 + 20 + 15);
    const autoOnly = scoreLead({ stage: "inquiry", activities: [{ type: "stage_change", at: daysAgo(1) }] }, NOW, TODAY);
    expect(autoOnly.reasons.some((x) => x.includes("touch"))).toBe(false);
  });

  it("penalises stale leads and overdue follow-ups without going below zero", () => {
    const r = scoreLead({
      stage: "inquiry", nextFollowUpDate: "2026-10-01",
      activities: [{ type: "note", at: daysAgo(45) }],
    }, NOW, TODAY);
    expect(r.score).toBe(0);
    expect(r.reasons).toContain("Follow-up overdue (-10)");
  });

  it("gives credit for a logged tour even before the stage moves", () => {
    const r = scoreLead({ stage: "inquiry", activities: [{ type: "tour", at: daysAgo(20) }] }, NOW, TODAY);
    // 10 stage + 5 (1 touch) + 10 toured, no recency bonus at 20 days
    expect(r.score).toBe(25);
  });
});

describe("helpers", () => {
  it("maps scores to tiers at the thresholds", () => {
    expect(tierFor(60)).toBe("hot");
    expect(tierFor(59)).toBe("warm");
    expect(tierFor(35)).toBe("warm");
    expect(tierFor(34)).toBe("cold");
  });

  it("treats later stages as having passed earlier ones", () => {
    expect(reachedStage("application", "tour")).toBe(true);
    expect(reachedStage("inquiry", "tour")).toBe(false);
    expect(reachedStage("moved_out", "tour")).toBe(true);
  });
});
