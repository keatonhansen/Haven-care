import { describe, expect, it } from "vitest";
import { conferenceDeadline, daysBetween, isOmbudsmanLate, noticeFollowUps, noticeProblem } from "./dischargeLogic.ts";

const draft = {
  reason: "needs_not_met" as const,
  reasonDetails: "Needs skilled nursing",
  noticeDate: "2026-10-01",
  effectiveDate: "2026-10-31",
  deliveredTo: "Jane and John Smith",
};

describe("noticeProblem", () => {
  it("accepts exactly 30 days notice", () => {
    expect(daysBetween("2026-10-01", "2026-10-31")).toBe(30);
    expect(noticeProblem(draft)).toBeNull();
  });
  it("requires an allowed reason for shorter notice", () => {
    const short = { ...draft, effectiveDate: "2026-10-20" };
    expect(noticeProblem(short)).toMatch(/at least 30 days/);
    expect(noticeProblem({ ...short, shortNoticeReason: "urgent_medical" })).toBeNull();
  });
  it("does not apply the 30-day rule to a resident's own move", () => {
    expect(noticeProblem({ ...draft, reason: "resident_choice", effectiveDate: "2026-10-05" })).toBeNull();
  });
  it("rejects a move date before the notice and blank reasons", () => {
    expect(noticeProblem({ ...draft, effectiveDate: "2026-09-30" })).toMatch(/before the notice/);
    expect(noticeProblem({ ...draft, reasonDetails: " " })).toMatch(/plain words/);
  });
});

describe("follow-ups", () => {
  const active = { reason: "nonpayment" as const, noticeDate: "2026-10-01", status: "active" as const };
  it("gives a 5 calendar day conference window", () => {
    expect(conferenceDeadline("2026-10-01")).toBe("2026-10-06");
  });
  it("flags the ombudsman copy as late after the notice day", () => {
    expect(isOmbudsmanLate(active, "2026-10-01")).toBe(false);
    expect(isOmbudsmanLate(active, "2026-10-02")).toBe(true);
    expect(isOmbudsmanLate({ ...active, ombudsmanSentAt: "2026-10-01T15:00:00Z" }, "2026-10-09")).toBe(false);
    expect(isOmbudsmanLate({ ...active, reason: "resident_choice" }, "2026-10-09")).toBe(false);
  });
  it("lists open steps until the notice is closed", () => {
    expect(noticeFollowUps(active, "2026-10-02")).toHaveLength(3);
    expect(noticeFollowUps({ ...active, conferenceRequestedDate: "2026-10-03" }, "2026-10-04")).toContain("Hold the requested conference");
    expect(noticeFollowUps({ ...active, status: "completed" }, "2026-10-02")).toEqual([]);
  });
});
