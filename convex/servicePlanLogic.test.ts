import { describe, expect, it } from "vitest";
import {
  changeFollowUp, changedItems, describeNoticeTimer, isClosed, noticeState, planDue, planMissing, type PlanItem,
} from "./servicePlanLogic.ts";

const item = (key: string, over: Partial<PlanItem> = {}): PlanItem => ({
  key, service: "Bathing", provider: "CNA", method: "Standby assist", frequency: "Twice weekly", ...over,
});

describe("planMissing", () => {
  it("needs at least one service", () => {
    expect(planMissing(null, [])).toContain("Add at least one service");
  });
  it("needs who, how and how often on each service", () => {
    expect(planMissing(null, [item("a", { provider: "", frequency: " " })])).toEqual(["Bathing: add who provides it, how often"]);
  });
  it("does not ask for reasons on the initial plan", () => {
    expect(planMissing(null, [item("a")])).toEqual([]);
  });
  it("asks for a reason on new, edited and stopped services in a revision", () => {
    const prev = [item("a"), item("b", { service: "Meds" })];
    const next = [item("a", { frequency: "Daily" }), item("b", { service: "Meds", discontinued: true }), item("c", { service: "Escort" })];
    expect(planMissing(prev, next)).toEqual(["Bathing: reason for change", "Meds: reason for change", "Escort: reason for change"]);
  });
  it("is satisfied once reasons are given, and unchanged items need none", () => {
    const prev = [item("a"), item("b")];
    expect(planMissing(prev, [item("a"), item("b", { frequency: "Daily", changeReason: "Fall" })])).toEqual([]);
  });
  it("rejects stopping a service that was never signed", () => {
    expect(planMissing(null, [item("a"), item("x", { discontinued: true, changeReason: "n/a" })])).toContain("Bathing: remove it instead of stopping it");
  });
});

describe("changedItems", () => {
  it("ignores whitespace-only edits", () => {
    expect(changedItems([item("a")], [item("a", { method: "Standby assist " })])).toEqual([]);
  });
});

describe("planDue", () => {
  it("is due 7 days after move-in when no plan is signed", () => {
    expect(planDue({ moveInDate: "2026-10-01", lastSignedDate: null, reviewDueDate: null, today: "2026-10-25" }))
      .toMatchObject({ status: "overdue", dueDate: "2026-10-08" });
  });
  it("follows the review date once signed", () => {
    expect(planDue({ moveInDate: "2026-01-01", lastSignedDate: "2026-10-01", reviewDueDate: "2026-10-30", today: "2026-10-25" }))
      .toMatchObject({ status: "due_soon", dueDate: "2026-10-30" });
  });
});

describe("notice timer", () => {
  const observed = "2026-10-25T10:00:00.000Z";
  const at = (iso: string) => new Date(iso).getTime();
  it("is pending inside 24 hours and late after", () => {
    expect(noticeState(observed, null, at("2026-10-26T09:59:00Z"))).toBe("pending");
    expect(noticeState(observed, null, at("2026-10-26T10:01:00Z"))).toBe("late");
  });
  it("tells on-time from late notices", () => {
    expect(noticeState(observed, "2026-10-26T09:00:00Z", 0)).toBe("notified");
    expect(noticeState(observed, "2026-10-26T11:00:00Z", 0)).toBe("notified_late");
  });
  it("describes time left and overdue", () => {
    expect(describeNoticeTimer(observed, at("2026-10-25T14:30:00Z"))).toBe("19h 30m left");
    expect(describeNoticeTimer(observed, at("2026-10-26T10:45:00Z"))).toBe("45m overdue");
  });
});

describe("change follow-up", () => {
  it("counts only signed reassessments and plans on or after the change", () => {
    expect(changeFollowUp("2026-10-20", ["2026-10-19"], ["2026-10-21"])).toEqual({ reassessed: false, planUpdated: true });
  });
  it("closes only when every step is done", () => {
    const done = { reassessed: true, planUpdated: true };
    expect(isClosed({ notifiedAt: "x", rnSignedAt: "y" }, done)).toBe(true);
    expect(isClosed({ notifiedAt: "x", rnSignedAt: null }, done)).toBe(false);
    expect(isClosed({ notifiedAt: "x", rnSignedAt: "y" }, { ...done, planUpdated: false })).toBe(false);
  });
});
