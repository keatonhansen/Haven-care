import { describe, expect, it } from "vitest";
import {
  MAX_DOSE_LINES, buildReviewPrompt, isReviewableDay, reviewErrorMessage, shortName, undocumentedWindows,
  type DoseLine,
} from "./emarReviewLogic.ts";

const line = (over: Partial<DoseLine> = {}): DoseLine => ({
  resident: "Mary S.", medication: "Metoprolol 25 mg (oral)", type: "scheduled", controlled: false,
  timeWindow: "morning", status: "given", administeredAt: null, detail: null, ...over,
});

describe("EMAR review prompt", () => {
  it("never sends full last names", () => {
    expect(shortName("Mary", "Smith")).toBe("Mary S.");
    expect(shortName(" Al ", "")).toBe("Al");
  });

  it("finds scheduled windows nobody charted", () => {
    expect(undocumentedWindows(["morning", "bedtime"], new Set(["morning"]))).toEqual(["bedtime"]);
  });

  it("marks controlled meds and keeps table cells on one line", () => {
    const text = buildReviewPrompt({
      communityName: "Lehi", day: "2026-12-18", timeZone: "America/Denver", dayComplete: true,
      lines: [line({ controlled: true, detail: "note: a | b\nc" })],
    });
    expect(text).toContain("[controlled]");
    expect(text).toContain("note: a b c");
    expect(text).toContain("missed or not charted");
  });

  it("caps very long days and says how many were left out", () => {
    const lines = Array.from({ length: MAX_DOSE_LINES + 3 }, () => line());
    const text = buildReviewPrompt({ communityName: "X", day: "2026-12-18", timeZone: "UTC", dayComplete: false, lines });
    expect(text).toContain("3 more doses were left out");
  });

  it("handles a day with no doses", () => {
    const text = buildReviewPrompt({ communityName: "X", day: "2026-12-18", timeZone: "UTC", dayComplete: true, lines: [] });
    expect(text).toContain("No doses were scheduled");
  });
});

describe("EMAR review rules", () => {
  it("only accepts recent, non-future days", () => {
    expect(isReviewableDay("2026-12-19", "2026-12-19", "2026-12-05")).toBe(true);
    expect(isReviewableDay("2026-12-20", "2026-12-19", "2026-12-05")).toBe(false);
    expect(isReviewableDay("2026-12-01", "2026-12-19", "2026-12-05")).toBe(false);
    expect(isReviewableDay("bad", "2026-12-19", "2026-12-05")).toBe(false);
  });

  it("gives a friendly sentence for every failure, including unknown codes", () => {
    expect(reviewErrorMessage("out_of_credits")).toBe("The AI reviewer is not available right now.");
    expect(reviewErrorMessage("agent_daily_limit_reached")).toMatch(/Try again later/);
    expect(reviewErrorMessage("owner_no_access")).toMatch(/Turn it on again/);
    expect(reviewErrorMessage("something_new")).toBe("The review didn't finish. Run it again.");
    expect(reviewErrorMessage(null)).toBe("The review didn't finish. Run it again.");
  });
});
